import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PilotComputerReply } from "@rakazo/core";
import { pollUntil, requestDeadline, retry, withAbort } from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";
import type Docker from "dockerode";
import { resolveComputerGpu } from "../computer-gpu.js";
import {
  COMPUTER_IMAGE,
  computerNetworkNameFor,
  computerNetworkOwnerFor,
  containerCreateOptions,
} from "../computer-spec.js";
import {
  computerBrowserProxyPacUrl,
  computerDns,
  computerGpu,
  controlViaLoopback,
  dataDir,
  docker,
  inspectSupervisorContainer,
  screenNetworkMode,
} from "../context.js";
import { ensureComputerEgress } from "../egress.js";
import { isRakazoContainer } from "../identity.js";
import { withBotLifecycleLock } from "../locks.js";
import {
  computerNetworkName,
  ensureBotNetwork,
  inspectNetworkIfPresent,
  removeUnusedComputerNetwork,
} from "../networks.js";
import { forgetRemovedComputerScreens } from "../screens.js";
import {
  CHECK_ANSWER_MS,
  dockerRead,
  endPilotRequests,
  inspect,
  PILOT_OWNER_LABEL as OWNER_LABEL,
  PILOT_COMPUTER_LABEL,
  pilotRequest,
  runs,
  TURN_OFF,
} from "./pilot-work.js";

const JOB_LABEL = "secondfire.pilotJob";
/** Whose job it is, so that nobody takes every place. */
const PERSON_LABEL = "secondfire.pilotPerson";
/** One start of a job's computer, apart from another for the same job. */
const TRY_LABEL = "secondfire.pilotTry";
/**
 * No job lasts this long: ten minutes for its person to sign in, ten for the job, what waits for an answer
 * after them, and the end. The computer turns itself off then, even when nobody is left to do it.
 */
const MOST_S = 35 * 60;
const GONE_MS = 10_000;
/** A start that is not over by then, from when it was asked for, failed: nobody waits for it any more. */
const START_MS = 45_000;
const OFF: PilotComputerReply = { ok: false, error: "off" };
const USUAL_LIMIT = 2;

/** How many may be on at the same time, for everyone on this server. */
export function resolvePilotComputerLimit(value = process.env.SECONDFIRE_PILOT_COMPUTERS): number {
  if (value === undefined || value.trim() === "") return USUAL_LIMIT;
  const limit = Number(value);
  if (Number.isSafeInteger(limit) && limit >= 1) return limit;
  getLogger().error(
    `SECONDFIRE_PILOT_COMPUTERS must be a positive integer: ${USUAL_LIMIT} is used instead`,
  );
  return USUAL_LIMIT;
}

let held: DatabaseSync | undefined;
/**
 * Pilot is of one supervisor in each installation: another one knows nothing of the jobs of the first, so it would
 * turn off their computers as left over, and count places of its own. The lock is on a file where the installation
 * has its data, and the system lets go of it when this process ends, however it does. The file also tells the next
 * supervisor which jobs are over.
 */
async function hold() {
  if (held) return held;
  await mkdir(dataDir, { recursive: true });
  const { DatabaseSync } = await import("node:sqlite");
  if (held) return held;
  const file = new DatabaseSync(path.join(dataDir, "pilot-supervisor.lock"));
  try {
    file.exec(`PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS over (job TEXT PRIMARY KEY, at INTEGER NOT NULL); COMMIT`);
    for (const { job, at } of file.prepare("SELECT job, at FROM over").all())
      over.set(String(job), Number(at));
  } catch (cause) {
    file.close();
    throw new Error("Another supervisor of this installation has Pilot", { cause });
  }
  held = file;
  return held;
}

/** Said before anybody is answered: the request to start may reach the supervisor that comes after this one. */
async function keepOver(job: string, at: number) {
  const file = await hold();
  file.prepare("DELETE FROM over WHERE at < ?").run(at - MOST_S * 1_000);
  file.prepare("INSERT OR REPLACE INTO over (job, at) VALUES (?, ?)").run(job, at);
}

/** A start of the bot's computer, and the job of Pilot beside it. */
type Beside = { id: string; boot: string; bot: string; space: string };
type Job = Beside & { job: string; person: string };
type Labels = Record<string, string>;

/** The name Pilot's computer of a bot goes by. No request about the bot itself ever reaches it. */
const nameFor = (bot: string) => `pilot-${bot}`;
let installation: string | undefined;
/** Never a guess: with another name, what is on would look as if it were somebody else's. */
async function ownerNow() {
  const runtime = await dockerRead(inspectSupervisorContainer());
  if (!runtime && screenNetworkMode === "isolated")
    throw new Error("Docker did not say which installation this is");
  installation ??= computerNetworkOwnerFor(dataDir, runtime);
  return installation;
}
/** What tells the computer of a start apart from every other, on every installation of this Docker. */
const labelsOf = (owner: string, { id, boot, bot, space }: Beside): Labels => ({
  [OWNER_LABEL]: owner,
  [PILOT_COMPUTER_LABEL]: `${id} ${boot}`,
  "rakazo.botId": nameFor(bot),
  "rakazo.spaceId": space,
});
const named = (labels: Labels, ...names: string[]) =>
  names.map((name) => labels[name] ?? "").join("\0");
const workOf = (labels: Labels) => named(labels, OWNER_LABEL, "rakazo.botId", JOB_LABEL);
/**
 * One start's own computer and network are named by this, so what it leaves is never another's: also when Docker
 * does not answer for one, and the same job asks again.
 */
const keyOf = (labels: Labels) =>
  `pilot-${createHash("sha256")
    .update(`${workOf(labels)}\0${named(labels, TRY_LABEL)}`)
    .digest("hex")
    .slice(0, 24)}`;

/** The jobs that have a computer of this process, or are getting one, by key. */
const jobs = new Map<string, { work: string; person: string; id?: string }>();
const startOf = ({ id, boot }: Pick<Beside, "id" | "boot">) => `${id} ${boot}`;
/**
 * By key, the start of the bot's computer beside which this process began one of Pilot's. It stays until Docker
 * said that nothing of it is left, so a Stop of any other start has nothing to ask Docker.
 */
const begun = new Map<string, string>();
/** Whether what was left from before this process is gone. */
let swept = false;
/** The jobs that were over before their computer was asked for, by when that was. None of them gets one any more. */
const over = new Map<string, number>();
/** Each one's tie to this process, by container. When it breaks, the computer turns itself off. */
const ties = new Map<
  string,
  { key: string; boot?: string; stream: NodeJS.ReadWriteStream & { destroy(): void } }
>();

const answered = () => AbortSignal.timeout(CHECK_ANSWER_MS);
const labelled = (labels: Labels) =>
  docker.listContainers({
    all: true,
    abortSignal: answered(),
    filters: {
      label: [
        PILOT_COMPUTER_LABEL,
        ...Object.entries(labels).map(([name, value]) => `${name}=${value}`),
      ],
    },
  });

/** What Docker says of the very thing about to be removed: Pilot's, and of this installation. */
const isOurs = (labels: Labels | null | undefined, owner: string) =>
  Boolean(labels?.[PILOT_COMPUTER_LABEL]) && labels?.[OWNER_LABEL] === owner;

/** Returns once Docker no longer knows it. It never starts again, so a late removal is harmless. */
async function remove(named: string) {
  const before = await inspect(docker.getContainer(named), answered());
  const id = before?.Id ?? named;
  if (before) {
    if (!isOurs(before.Config.Labels, await ownerNow()))
      throw new Error("Not a computer of Pilot's on this installation");
    // By Docker's own id: a name could be another one's by now.
    const container = docker.getContainer(id);
    endPilotRequests(id, before.State.StartedAt);
    await withAbort(container.remove({ force: true }), answered()).catch((error) => {
      // Gone, or Docker is removing it already.
      if (![404, 409].includes((error as { statusCode?: number })?.statusCode ?? 0)) throw error;
    });
    await pollUntil(async () => !(await inspect(container, answered())), {
      intervalMs: 50,
      timeoutMs: GONE_MS,
      onTimeout: () => {
        throw new Error("Pilot's computer is still there");
      },
    });
  }
  forget(id);
}

function forget(id: string) {
  const tie = ties.get(id);
  ties.delete(id);
  tie?.stream.destroy();
  if (tie?.boot) endPilotRequests(id, tie.boot);
  forgetRemovedComputerScreens(id);
}

/** Turns off every computer with these labels. The rest that belonged to it goes without anybody waiting. */
async function turnOff(labels: Labels) {
  const found = await labelled(labels);
  for (const { Labels } of found) jobs.delete(keyOf(Labels));
  try {
    await Promise.all(found.map(({ Id }) => remove(Id)));
  } finally {
    if (found.length) void tidy();
  }
}

/**
 * Removes the computers and the networks of this installation that no job here has: left from before this
 * process, or by a job that is over, also when Docker had removed its computer already.
 */
async function tidyOnce() {
  await hold();
  const asked = [...begun.keys()].filter((key) => !jobs.has(key));
  const owner = await ownerNow();
  const left = (await labelled({ [OWNER_LABEL]: owner })).filter(
    ({ Labels }) => !jobs.has(keyOf(Labels)),
  );
  for (const [id, { key }] of ties) if (jobs.get(key)?.id !== id) forget(id);
  const removed = await Promise.allSettled(left.map(({ Id }) => remove(Id)));
  const networks = await dockerRead(
    docker.listNetworks({ filters: { label: [PILOT_COMPUTER_LABEL, `${OWNER_LABEL}=${owner}`] } }),
  );
  const cleared = await Promise.allSettled(
    networks.map(({ Id, Labels }) =>
      dockerRead(clearNetwork(Id, Labels?.[PILOT_COMPUTER_LABEL] ?? "", owner)),
    ),
  );
  for (const one of [...removed, ...cleared]) if (one.status === "rejected") throw one.reason;
  swept = true;
  for (const key of asked) if (!jobs.has(key)) begun.delete(key);
}

/** By Docker's own id, which never becomes another network's, and only one that still says it is ours. */
const clearNetwork = (id: string, key: string, owner: string) =>
  withBotLifecycleLock(key, async () => {
    if (jobs.has(key)) return;
    const network = await inspectNetworkIfPresent(id);
    if (!network || !isOurs(network.Labels, owner)) return;
    if (network.Name !== computerNetworkNameFor(key)) return;
    await removeUnusedComputerNetwork(network.Id);
    if (await inspectNetworkIfPresent(network.Id))
      throw new Error("The network of Pilot's computer is still there");
  });

let tidying: Promise<void> | undefined;
let more = false;
/** Asked again until Docker did it. */
function tidy() {
  more = true;
  tidying ??= (async () => {
    while (more) {
      more = false;
      await retry(tidyOnce, {
        attempts: Number.POSITIVE_INFINITY,
        retryable: () => true,
        delayMs: [1_000, 2_000, 5_000, 15_000, 60_000],
        onRetry: (error) =>
          getLogger().warn("Pilot left something on Docker, and it is removed later", { error }),
      });
    }
  })().finally(() => {
    tidying = undefined;
  });
  return tidying;
}

/** No job goes on without the process that started its computer, so none is left from before. */
export function sweepPilotBrowsers() {
  // Said once in the log, before anybody needs it.
  resolvePilotComputerLimit();
  return tidy();
}

/** Whether a computer is Pilot's own for this bot, and for this job where one is named. */
export async function isPilotComputer(id: string, name: string, space: string, job?: string) {
  const info = await inspect(docker.getContainer(id), answered());
  const labels = info?.Config.Labels;
  return Boolean(
    info &&
      labels?.[PILOT_COMPUTER_LABEL] &&
      labels[OWNER_LABEL] === (await ownerNow()) &&
      isRakazoContainer(info, name, space) &&
      (job === undefined || labels[JOB_LABEL] === job),
  );
}

/**
 * Whether Pilot can have a computer beside this start at all, known without Docker. `told`: the server knows of a
 * job there, which matters only until what an earlier process left is gone.
 */
export const pilotMayBeBeside = (beside: Pick<Beside, "id" | "boot">, told: boolean) =>
  (told && !swept) || [...begun.values()].includes(startOf(beside));

/** Whether Pilot still has a computer beside this start of the bot's. Turns nothing off. */
export const pilotBrowserBeside = async (beside: Beside) =>
  (await labelled(labelsOf(await ownerNow(), beside))).length > 0;

/** Stop, for a start of the bot's computer: what Pilot had beside it is gone once this returns. */
export const stopPilotBrowser = async (beside: Beside) =>
  turnOff(labelsOf(await ownerNow(), beside));

/** The end of a job, once `isPilotComputer` said that this is its computer. */
export const endPilotBrowser = async (id: string) => {
  const info = await inspect(docker.getContainer(id), answered());
  if (info) jobs.delete(keyOf(info.Config.Labels));
  try {
    await remove(id);
  } finally {
    void tidy();
  }
};

/** Turns off the computer of a job whose start nobody heard the end of. A start that comes after this is refused. */
export async function dropPilotBrowser(
  id: string,
  bot: string,
  space: string,
  job: string,
): Promise<PilotComputerReply> {
  const boot = pilotRequest.getStore()?.boot;
  const now = Date.now();
  for (const [old, at] of over) if (now - at > MOST_S * 1_000) over.delete(old);
  over.set(job, now);
  await bestEffort("keep that a job of Pilot is over", keepOver(job, now));
  if (boot)
    // After a start that is still going on.
    await withBotLifecycleLock(bot, async () =>
      turnOff({ ...labelsOf(await ownerNow(), { id, boot, bot, space }), [JOB_LABEL]: job }),
    );
  return OFF;
}

/**
 * A computer for one job of Pilot, beside the one of its bot: the same image and limits, a network
 * and a home of its own, and nothing of the bot's or of the server's in it. It ends with the job,
 * with the bot's computer and with this process, and is never started again. The same job asking again
 * gets the computer it has.
 */
export async function startPilotBrowser(
  id: string,
  bot: string,
  space: string,
  job: string,
  person: string,
  signal: AbortSignal,
): Promise<PilotComputerReply> {
  const boot = pilotRequest.getStore()?.boot;
  // Where all computers share one network, the bot could reach Pilot's.
  if (!boot || screenNetworkMode === "internal") return OFF;
  const asked = { id, boot, bot, space, job, person };
  // Counted from here, whatever it waits for: the turn of its bot, an earlier job that goes off, or Docker.
  const deadline = requestDeadline(START_MS, "Pilot's computer did not start in time.", signal);
  try {
    await withAbort(hold(), deadline.signal);
    // What a start that failed leaves goes under the turn of its bot, without anybody waiting for it.
    const started = withBotLifecycleLock(bot, () => start(asked, deadline.signal));
    return await withAbort(started, deadline.signal);
  } catch (error) {
    getLogger().error("Pilot's computer did not start", error);
    return OFF;
  } finally {
    deadline.dispose();
  }
}

async function start(asked: Job, signal: AbortSignal): Promise<PilotComputerReply> {
  const { id, boot, bot, space, job, person } = asked;
  const asks: Promise<unknown>[] = [];
  /** One thing asked of Docker. It may answer after this start gave up. */
  const ask = <T>(call: Promise<T>) => {
    asks.push(call);
    return withAbort(call, signal);
  };
  const owns = async () => {
    const info = await ask(inspect(docker.getContainer(id), answered()));
    return Boolean(info && runs(info, boot) && isRakazoContainer(info, bot, space)) && info;
  };
  const ended = () => signal.aborted || over.has(job);
  if (ended()) return OFF;
  const beside = await owns();
  if (!beside || ended()) return OFF;
  const owner = await ask(ownerNow());
  const labels = {
    ...labelsOf(owner, asked),
    [JOB_LABEL]: job,
    [PERSON_LABEL]: person,
    [TRY_LABEL]: crypto.randomUUID(),
  };
  const key = keyOf(labels);
  const work = workOf(labels);
  const name = nameFor(bot);
  const has = [...jobs.values()].find((one) => one.work === work)?.id;
  const on = has ? await ask(inspect(docker.getContainer(has), answered())) : undefined;
  if (on?.State.Running)
    return { ok: true, computer: { id: on.Id, botId: name, boot: on.State.StartedAt } };
  // An earlier job of the same bot is over.
  await ask(turnOff({ [OWNER_LABEL]: owner, "rakazo.botId": name, "rakazo.spaceId": space }));
  // From the answer to the place taken nothing else runs, so two starts never take the same one.
  const taken = new Map(
    (await ask(labelled({ [OWNER_LABEL]: owner }))).map(({ Labels }) => [
      keyOf(Labels),
      Labels[PERSON_LABEL],
    ]),
  );
  for (const [other, one] of jobs) taken.set(other, one.person);
  const theirs = [...taken.values()].filter((one) => one === person).length;
  const limit = resolvePilotComputerLimit();
  // One place is always left for somebody else, where there is more than one.
  const yours = theirs >= Math.max(1, limit - 1);
  if (yours || taken.size >= limit) {
    void tidy();
    return { ok: false, error: yours ? "yours" : "full" };
  }
  const mine: { work: string; person: string; id?: string } = { work, person };
  jobs.set(key, mine);
  begun.set(key, startOf(asked));

  const done = () => {
    if (jobs.get(key) === mine) jobs.delete(key);
    void tidy();
  };
  try {
    const runtime = await ask(inspectSupervisorContainer());
    await ask(ensureComputerEgress());
    await ask(withBotLifecycleLock(key, () => ensureBotNetwork(key, owner)));
    const env = beside.Config.Env;
    const created = await ask(
      options(key, name, space, labels, runtime, env).then((one) => docker.createContainer(one)),
    );
    mine.id = created.id;
    await ask(created.start());
    await ask(tie(created, key));
    const { State } = await ask(created.inspect());
    const tied = ties.get(created.id);
    if (tied) tied.boot = State.StartedAt;
    // Also when Docker no longer says whether the bot's computer is on.
    void Promise.race([docker.getContainer(id).wait(), created.wait()]).then(done, done);
    if (!State.Running || ended() || !(await owns()))
      throw new Error("The job ended while its computer was starting");
    return { ok: true, computer: { id: created.id, botId: name, boot: State.StartedAt } };
  } catch (error) {
    getLogger().error("Pilot's computer did not start", error);
    if (jobs.get(key) === mine) jobs.delete(key);
    await bestEffort("turn off Pilot's computer", turnOff(labels));
    done();
    // What Docker does late is nobody's, and goes as well.
    void Promise.allSettled(asks).then(done);
    return OFF;
  }
}

async function options(
  key: string,
  name: string,
  space: string,
  labels: Labels,
  runtime: Docker.ContainerInspectInfo | undefined,
  env: string[],
) {
  const image = await docker.getImage(COMPUTER_IMAGE).inspect();
  const usual = containerCreateOptions({
    name: `secondfire-${key}`,
    image: COMPUTER_IMAGE,
    botId: name,
    spaceId: space,
    homePath: "",
    networkMode: computerNetworkName(key, runtime),
    controlToken: crypto.randomUUID(),
    publishControlPort: controlViaLoopback,
    dns: computerDns,
    gpu: computerGpu && resolveComputerGpu(),
    browserProxyPacUrl: computerBrowserProxyPacUrl,
  });
  return {
    ...usual,
    // Its first process stays the image's own.
    Cmd: [
      ...["/usr/bin/env", "-u", "LD_PRELOAD", "/bin/sh", "-c"],
      `(sleep ${MOST_S}; ${TURN_OFF}) & exec "$@"`,
      "pilot",
      ...(image.Config.Cmd as string[]),
    ],
    // The clock and the language of the bot's computer.
    Env: [...usual.Env, ...env.filter((entry) => /^(TZ|LANGUAGE)=/.test(entry))],
    Labels: { ...usual.Labels, ...labels },
    // The home is the image's own, and goes with the computer.
    HostConfig: { ...usual.HostConfig, Binds: undefined, Mounts: undefined, AutoRemove: true },
  };
}

/** A process in it reads from this one. When there is nothing left to read from, it turns it off. */
async function tie(container: Docker.Container, key: string) {
  const exec = await container.exec({
    Cmd: ["/bin/sh", "-c", `cat >/dev/null; ${TURN_OFF}`],
    AttachStdin: true,
    AttachStdout: true,
    Env: ["LD_PRELOAD="],
  });
  const stream = await exec.start({ hijack: true, stdin: true });
  stream.on("error", () => undefined).resume();
  ties.set(container.id, { key, stream });
}
