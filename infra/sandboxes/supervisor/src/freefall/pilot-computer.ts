import type { PilotComputerReply } from "@rakazo/core";
import { pollUntil } from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";
import type Docker from "dockerode";
import { resolveComputerGpu } from "../computer-gpu.js";
import {
  COMPUTER_IMAGE,
  computerNetworkOwnerFor,
  containerCreateOptions,
  sanitizeIdentifier,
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
import { computerNetworkName, ensureBotNetwork, removeBotNetwork } from "../networks.js";
import { forgetRemovedComputerScreens } from "../screens.js";
import { withKeyedLock } from "../supervisor-logic.js";
import {
  CHECK_ANSWER_MS,
  endPilotRequests,
  inspect,
  PILOT_COMPUTER_LABEL,
  pilotRequest,
  runs,
  TURN_OFF,
} from "./pilot-work.js";

/** Whose it is, on a Docker host that several installations share. */
const OWNER_LABEL = "secondfire.pilotOwner";
/**
 * No job lasts this long: ten minutes, what waits for an answer after them, and the end. The
 * computer turns itself off then, even when nobody is left to do it.
 */
const MOST_S = 25 * 60;
const GONE_MS = 10_000;
const OFF: PilotComputerReply = { ok: false, error: "off" };

/** How many may be on at the same time, for everyone on this server. */
export function resolvePilotComputerLimit(value = process.env.SECONDFIRE_PILOT_COMPUTERS): number {
  if (value === undefined || value.trim() === "") return 2;
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error("SECONDFIRE_PILOT_COMPUTERS must be a positive integer");
  return limit;
}
const computerLimit = resolvePilotComputerLimit();

/** The name Pilot's computer of a bot goes by. No request about the bot itself ever reaches it. */
const nameFor = (bot: string) => `pilot-${bot}`;
const starts = new Map<string, Promise<unknown>>();
/** Each one's tie to this process. When it breaks, the computer turns itself off. */
const ties = new Map<string, NodeJS.ReadWriteStream & { destroy(): void }>();
let swept: Promise<unknown> = Promise.resolve();

const answered = () => AbortSignal.timeout(CHECK_ANSWER_MS);
const labelled = (label: string) =>
  docker.listContainers({ all: true, abortSignal: answered(), filters: { label: [label] } });
const turnOffAll = async (label: string) => {
  const found = await labelled(label);
  await Promise.all(found.map((one) => turnOff(one.Id)));
};

/** Returns once Docker no longer knows it. It never starts again, so a late removal is harmless. */
async function turnOff(id: string) {
  const container = docker.getContainer(id);
  const before = await inspect(container, answered());
  if (before) {
    endPilotRequests(id, before.State.StartedAt);
    await container.remove({ force: true }).catch((error) => {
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
  ties.get(id)?.destroy();
  ties.delete(id);
  forgetRemovedComputerScreens(id);
  const name = before?.Config.Labels["rakazo.botId"];
  // Nobody waits for it: the network of a computer that is gone reaches nothing.
  if (name)
    void bestEffort(
      "remove the network of Pilot's computer",
      withBotLifecycleLock(name, () => removeBotNetwork(name)),
    );
}

/** No job goes on without the process that started its computer, so none is left from before. */
export function sweepPilotBrowsers() {
  swept = bestEffort(
    "turn off the Pilot computers left from before",
    inspectSupervisorContainer().then((runtime) =>
      turnOffAll(`${OWNER_LABEL}=${computerNetworkOwnerFor(dataDir, runtime)}`),
    ),
  );
  return swept;
}

/** Stop, for a start of the bot's computer: what Pilot had beside it is gone once this returns. */
export async function stopPilotBrowser(id: string, bot: string, boot: string) {
  const found = await labelled(`${PILOT_COMPUTER_LABEL}=${id} ${boot}`);
  const own = found.filter((one) => one.Labels["rakazo.botId"] === nameFor(bot));
  await Promise.all(own.map((one) => turnOff(one.Id)));
}

/** The end of a job. Any computer that is not Pilot's own stays as it is. */
export async function endPilotBrowser(id: string) {
  const info = await inspect(docker.getContainer(id), answered());
  if (info?.Config.Labels[PILOT_COMPUTER_LABEL]) await turnOff(id);
}

/**
 * A computer for one job of Pilot, beside the one of its bot: the same image and limits, a network
 * and a home of its own, and nothing of the bot's or of the server's in it. It ends with the job,
 * with the bot's computer and with this process, and is never started again.
 */
export async function startPilotBrowser(
  id: string,
  bot: string,
  space: string,
  signal: AbortSignal,
): Promise<PilotComputerReply> {
  const boot = pilotRequest.getStore()?.boot;
  // Where all computers share one network, the bot could reach Pilot's.
  if (!boot || screenNetworkMode === "internal") return OFF;
  await swept;
  const owns = async () => {
    const info = await inspect(docker.getContainer(id), answered());
    return Boolean(info && runs(info, boot) && isRakazoContainer(info, bot, space)) && info;
  };
  const name = nameFor(bot);
  try {
    return await withBotLifecycleLock(bot, async () => {
      const beside = await owns();
      if (!beside || signal.aborted) return OFF;
      await turnOffAll(`rakazo.botId=${name}`);
      const runtime = await inspectSupervisorContainer();
      const owner = computerNetworkOwnerFor(dataDir, runtime);
      return withKeyedLock(starts, "start", async () => {
        const on = await labelled(`${OWNER_LABEL}=${owner}`);
        if (on.length >= computerLimit) return { ok: false, error: "full" };
        return withBotLifecycleLock(name, async () => {
          let created: Docker.Container | undefined;
          try {
            await ensureComputerEgress();
            await ensureBotNetwork(name, owner);
            created = await docker.createContainer(
              await options(name, space, `${id} ${boot}`, owner, runtime, beside.Config.Env),
            );
            await created.start();
            await tie(created);
            const ended = Promise.race([docker.getContainer(id).wait(), created.wait()]);
            const off = () => over(created!.id);
            void ended.then(off, off);
            const { State } = await created.inspect();
            if (!State.Running || signal.aborted || !(await owns()))
              throw new Error("The job ended while its computer was starting");
            return { ok: true, computer: { id: created.id, botId: name, boot: State.StartedAt } };
          } catch (error) {
            getLogger().error("Pilot's computer did not start", error);
            if (created) await over(created.id);
            return OFF;
          }
        });
      });
    });
  } catch (error) {
    getLogger().error("Pilot's computer did not start", error);
    return OFF;
  }
}

/** Also when Docker no longer says whether the bot's computer is on. */
const over = (id: string) => bestEffort("turn off Pilot's computer", turnOff(id));

async function options(
  name: string,
  space: string,
  beside: string,
  owner: string,
  runtime: Docker.ContainerInspectInfo | undefined,
  env: string[],
) {
  const image = await docker.getImage(COMPUTER_IMAGE).inspect();
  const usual = containerCreateOptions({
    name: `secondfire-${sanitizeIdentifier(name)}`,
    image: COMPUTER_IMAGE,
    botId: name,
    spaceId: space,
    homePath: "",
    networkMode: computerNetworkName(name, runtime),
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
    Labels: { ...usual.Labels, [PILOT_COMPUTER_LABEL]: beside, [OWNER_LABEL]: owner },
    // The home is the image's own, and goes with the computer.
    HostConfig: { ...usual.HostConfig, Binds: undefined, Mounts: undefined, AutoRemove: true },
  };
}

/** A process in it reads from this one. When there is nothing left to read from, it turns it off. */
async function tie(container: Docker.Container) {
  const exec = await container.exec({
    Cmd: ["/bin/sh", "-c", `cat >/dev/null; ${TURN_OFF}`],
    AttachStdin: true,
    AttachStdout: true,
    Env: ["LD_PRELOAD="],
  });
  const stream = await exec.start({ hijack: true, stdin: true });
  stream.on("error", () => undefined).resume();
  ties.set(container.id, stream);
}
