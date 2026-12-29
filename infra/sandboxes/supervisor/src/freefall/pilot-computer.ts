import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PilotComputerReply } from "@secondfire/core";
import { pollUntil, requestDeadline, retry, withAbort } from "@secondfire/core";
import { bestEffort, getLogger } from "@secondfire/logging";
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
import { isSecondfireContainer } from "../identity.js";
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
/** One start of a job's computer, apart from another for the same job, as the server named it before it asked. */
const START_LABEL = "secondfire.pilotStart";
/**
 * No job lasts this long: ten minutes for its person to sign in, ten for the job, what waits for an answer
 * after them, and the end. The computer turns itself off then, even when nobody is left to do it.
 */
const MOST_S = 35 * 60;
/** How much longer than the person's ten minutes their browser is there: what they gave back at the last moment counts. */
const LATE_MS = 20_000;
/** How long a computer has from when its end is asked for: to close every page, pass the files and go off. */
const END_MS = 100_000;
const GONE_MS = 10_000;
/** A start that is not over by then, from when it was asked for, failed: nobody waits for it any more. */
const START_MS = 45_000;
/**
 * How long an answer of Docker's is waited for after its start gave up. From then on Docker is asked what it has of that
 * start (`turnOff`), so a request that never gets an answer keeps no Stop and no end waiting for ever.
 */
const ASKED_MS = 60_000;
/**
 * How often what nobody here has is looked for. Docker may create a computer after its answer was lost. Nobody ever
 * turned that one on, so it holds nothing and only waits to be removed.
 */
const LOOK_MS = 10 * 60_000;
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
 * has its data, and the system lets go of it when this process ends, however it does. Whatever is asked about Pilot's
 * computers passes here first (`engine.ts`): to turn one on, to work in it, to end it or to stop it.
 */
export async function holdPilot() {
  if (held) return held;
  await mkdir(dataDir, { recursive: true });
  const { DatabaseSync } = await import("node:sqlite");
  if (held) return held;
  const file = new DatabaseSync(path.join(dataDir, "pilot-supervisor.lock"));
  try {
    // This file holds no data. A disk journal would outlive a killed supervisor and change on restart.
    file.exec(
      "PRAGMA journal_mode = MEMORY; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT",
    );
  } catch (cause) {
    file.close();
    throw new Error("Another supervisor of this installation has Pilot", { cause });
  }
  held = file;
  return held;
}

/** A start of the bot's computer, and the job of Pilot beside it. */
type Beside = { id: string; boot: string; bot: string; space: string };
/** What a computer is for. Only a word about one of an earlier version names no start. */
type For = { job: string; start?: string };
type Job = Beside & { job: string; start: string; person: string };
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
const forOf = ({ job, start }: For): Labels => ({
  [JOB_LABEL]: job,
  ...(start && { [START_LABEL]: start }),
});
/**
 * One start's own computer and network are named by this, so what it leaves is never another's: also when Docker
 * does not answer for one, and the same job asks again.
 */
const keyOf = (labels: Labels) =>
  `pilot-${createHash("sha256")
    .update(
      [OWNER_LABEL, "rakazo.botId", JOB_LABEL, START_LABEL]
        .flatMap((name) => labels[name] ?? [])
        .join("\0"),
    )
    .digest("hex")
    .slice(0, 24)}`;

/** The jobs that have a computer of this process, or are getting one, by key. */
const jobs = new Map<string, { person: string; id?: string }>();
const startOf = ({ id, boot }: Pick<Beside, "id" | "boot">) => `${id} ${boot}`;
/**
 * By key, the start of the bot's computer beside which this process began one of Pilot's. It stays until Docker
 * said that nothing of it is left, so a Stop of any other start has nothing to ask Docker.
 */
const begun = new Map<string, string>();
/** By key, what a start that gave up asked of Docker: a computer that it creates late is on until this is over. */
const late = new Map<string, Promise<unknown>>();
/** Whether what was left from before this process is gone. */
let swept = false;
/** The starts, by name or else by job, that were over before their computer was asked for, by when. None gets one. */
const over = new Map<string, number>();
/** Each one's tie to this process, by container. When it breaks, the computer turns itself off. */
const ties = new Map<
  string,
  { key: string; boot?: string; stream: NodeJS.ReadWriteStream & { destroy(): void } }
>();

/**
 * When a computer goes off, by container, whoever is left to ask for it. Only Docker's word that this very one is gone
 * takes it away. `asked`: its end is on the way, and a second word of it gives no more time.
 */
const limits = new Map<string, { timer: NodeJS.Timeout; asked: boolean }>();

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
  clearTimeout(limits.get(id)?.timer);
  limits.delete(id);
  forget(id);
}

function forget(id: string) {
  const tie = ties.get(id);
  ties.delete(id);
  tie?.stream.destroy();
  if (tie?.boot) endPilotRequests(id, tie.boot);
  forgetRemovedComputerScreens(id);
}

/** Turns off every computer with these labels, or that of one start. What belonged to it goes without anybody waiting. */
async function turnOff(labels: Labels, only?: string) {
  const found = (await labelled(labels)).filter(({ Labels }) => !only || keyOf(Labels) === only);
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
  await holdPilot();
  const asked = [...begun.keys()].filter((key) => !jobs.has(key) && !late.has(key));
  const owner = await ownerNow();
  const left = (await labelled({ [OWNER_LABEL]: owner })).filter(({ Id, Labels }) => {
    const has = jobs.get(keyOf(Labels));
    // Until Docker says which one it created, any of this job may be it.
    return !has || (has.id !== undefined && has.id !== Id);
  });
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
  for (const key of asked) if (!jobs.has(key) && !late.has(key)) begun.delete(key);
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

let looks = false;
/** No job goes on without the process that started its computer, so none is left from before, nor by a lost answer. */
export function sweepPilotBrowsers() {
  if (!looks) setInterval(() => void tidy(), LOOK_MS).unref();
  looks = true;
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
      isSecondfireContainer(info, name, space) &&
      (job === undefined || labels[JOB_LABEL] === job),
  );
}

/**
 * Whether Pilot can have a computer beside this start at all, known without Docker. `told`: the server knows of a
 * job there, which matters only until what an earlier process left is gone.
 */
export const pilotMayBeBeside = (beside: Pick<Beside, "id" | "boot">, told: boolean) =>
  (told && !swept) || [...begun.values()].includes(startOf(beside));

/** What Docker may still create for these. */
const comes = (which: (key: string) => boolean) =>
  [...late].flatMap(([key, asks]) => (which(key) ? asks : []));
const besideOf = (beside: Beside) => (key: string) => begun.get(key) === startOf(beside);

/** Whether Pilot still has a computer beside this start of the bot's, or may get one. Turns nothing off. */
export const pilotBrowserBeside = async (beside: Beside) =>
  comes(besideOf(beside)).length > 0 ||
  (await labelled(labelsOf(await ownerNow(), beside))).length > 0;

/** Stop, for a start of the bot's computer: what Pilot had beside it is gone once this returns. */
export async function stopPilotBrowser(beside: Beside) {
  await withAbort(Promise.all(comes(besideOf(beside))), answered());
  await turnOff(labelsOf(await ownerNow(), beside));
}

function goesOffIn(id: string, ms: number, asked: boolean) {
  clearTimeout(limits.get(id)?.timer);
  const over = () => void bestEffort("turn off Pilot's computer in time", endPilotBrowser(id));
  limits.set(id, { timer: setTimeout(over, ms).unref(), asked });
}

/** From here on the person has this browser to themselves, for no longer than that. */
export const beginPilotTurn = (id: string, left: number) => goesOffIn(id, left + LATE_MS, false);

/** Somebody asks for its end. What was asked for in time may finish, and it goes off also when that never does. */
export function pilotEndAsked(id: string) {
  if (!limits.get(id)?.asked) goesOffIn(id, END_MS, true);
}

/**
 * The end of one computer, once `isPilotComputer` said that it is Pilot's: this very one, never another of the same
 * job. When Docker does not do it now, it is asked again until it did.
 */
export async function endPilotBrowser(id: string) {
  for (const [key, one] of jobs) if (one.id === id) jobs.delete(key);
  try {
    await remove(id);
  } finally {
    void tidy();
  }
}

/**
 * Turns off the computer of a start that nobody heard the end of. One that comes after this is refused. It answers only
 * once Docker knows of none, and is waiting to create none. A word that names no start is about one that had no name
 * either: a job may have another one by now, which stays.
 */
export async function dropPilotBrowser(
  id: string,
  bot: string,
  space: string,
  of: For,
): Promise<PilotComputerReply> {
  const boot = pilotRequest.getStore()?.boot;
  const now = Date.now();
  for (const [old, at] of over) if (now - at > MOST_S * 1_000) over.delete(old);
  over.set(of.start ?? of.job, now);
  if (!boot) return OFF;
  const labels = { ...labelsOf(await ownerNow(), { id, boot, bot, space }), ...forOf(of) };
  const own = keyOf(labels);
  // After a start that is still going on.
  const off = () => withBotLifecycleLock(bot, () => turnOff(labels, own));
  await off();
  const asks = comes((key) => key === own);
  if (asks.length) {
    // Without keeping the bot waiting.
    await withAbort(Promise.all(asks), answered());
    await off();
  }
  return OFF;
}

/**
 * A computer for one job of Pilot, beside the one of its bot: the same image and limits, a network
 * and a home of its own, and nothing of the bot's or of the server's in it. It ends with the job,
 * with the bot's computer and with this process, and is never started again. The same start asking again
 * gets the computer it has.
 */
export async function startPilotBrowser(
  id: string,
  bot: string,
  space: string,
  { job, start: named, person }: Pick<Job, "job" | "start" | "person">,
  signal: AbortSignal,
): Promise<PilotComputerReply> {
  const boot = pilotRequest.getStore()?.boot;
  // Where all computers share one network, the bot could reach Pilot's.
  if (!boot || screenNetworkMode === "internal") return OFF;
  const asked = { id, boot, bot, space, job, start: named, person };
  // Counted from here, whatever it waits for: the turn of its bot, an earlier job that goes off, or Docker.
  const deadline = requestDeadline(START_MS, "Pilot's computer did not start in time.", signal);
  try {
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
  const { id, boot, bot, space, person } = asked;
  const asks: Promise<unknown>[] = [];
  /** One thing asked of Docker. It may answer after this start gave up. */
  const ask = <T>(call: Promise<T>) => {
    asks.push(call);
    return withAbort(call, signal);
  };
  const owns = async () => {
    const info = await ask(inspect(docker.getContainer(id), answered()));
    return Boolean(info && runs(info, boot) && isSecondfireContainer(info, bot, space)) && info;
  };
  const ended = () => signal.aborted || over.has(asked.start);
  if (ended()) return OFF;
  const beside = await owns();
  if (!beside || ended()) return OFF;
  const owner = await ask(ownerNow());
  const labels = { ...labelsOf(owner, asked), ...forOf(asked), [PERSON_LABEL]: person };
  const key = keyOf(labels);
  const name = nameFor(bot);
  const has = jobs.get(key)?.id;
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
  const mine: { person: string; id?: string } = { person };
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
    // What Docker does late is nobody's, and goes as well.
    const time = new Promise((over) => setTimeout(over, ASKED_MS).unref());
    const settled = Promise.race([Promise.allSettled(asks), time]).then(() => {
      late.delete(key);
      done();
    });
    late.set(key, settled);
    await bestEffort("turn off Pilot's computer", turnOff(labels));
    done();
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
  // The browser of an earlier image goes out by itself, and may send twice.
  if (image.Config.Labels?.["secondfire.pilot.passage"] !== "1")
    throw new Error("This image of the computer is too old for Pilot");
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
    // The clock and the language of the bot's computer. Its browser is told whom it is for.
    Env: [
      ...usual.Env,
      "SECONDFIRE_PILOT_BROWSER=1",
      ...env.filter((entry) => /^(TZ|LANGUAGE)=/.test(entry)),
    ],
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
