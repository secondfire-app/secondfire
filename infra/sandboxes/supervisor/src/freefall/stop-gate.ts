import { pollUntil, requestDeadline, withAbort } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";
import type Docker from "dockerode";
import type { Context, MiddlewareHandler } from "hono";
import { computerNetworkNameFor, containerNetworkName } from "../computer-spec.js";
import { docker } from "../context.js";
import { isSecondfireContainer } from "../identity.js";
import { withBotLifecycleLock } from "../locks.js";
import { inspectNetworkIfPresent, reconnectBotComputer } from "../networks.js";
import { computerScreenBoots, computerScreens } from "../screens.js";
import { clearComputerScreenRegistry } from "../supervisor-logic.js";
import { pilotBrowserBeside, pilotMayBeBeside, stopPilotBrowser } from "./pilot-computer.js";
import {
  CHECK_ANSWER_MS,
  endPilotRequests,
  inspect,
  PILOT_COMPUTER_LABEL,
  PILOT_COMPUTER_STOPPED,
  pilotRequest,
  pilotRequestSignal,
  runs,
  START_GUARD,
  startIdentity,
  TURN_OFF,
} from "./pilot-work.js";

const BOOT_HEADER = "x-rakazo-pilot-boot";
/** "<container id> <start>" a Pilot Stop turned off, which starts again as it is. */
const KEEP_HEADER = "x-rakazo-pilot-keep";
/** How long Stop takes in all from when it arrives, waiting for the bot's lock included. */
const STOP_ANSWER_MS = 12_000;
const STOP_LOOK_MS = 250;
/** Docker's full container id: one that Docker no longer knows was removed, with its start. */
const FULL_ID = /^[0-9a-f]{64}$/;

const pilotRefusal = { ok: false, error: PILOT_COMPUTER_STOPPED } as const;

/**
 * A Pilot run's request names the computer start it began on. Once that start ended, by
 * Stop or otherwise, the request gets 409: it never reaches a computer started since, even
 * after this process restarted, because the proof is Docker's.
 */
export const pilotBootGate: MiddlewareHandler = async (c, next) => {
  const boot = c.req.header(BOOT_HEADER);
  if (!boot) return next();
  const id = c.req.param("id") ?? "";
  // Without Docker's answer the request fails too: it never reaches the computer.
  const current = await inspect(docker.getContainer(id), AbortSignal.timeout(CHECK_ANSWER_MS));
  if (!runs(current, boot)) return c.json(pilotRefusal, 409);
  await pilotRequest.run({ id, boot, signal: pilotRequestSignal(id, boot) }, next);
};

/**
 * A Pilot run asks for its computer only on the start it began on: once that start ended, the
 * computer is neither started again nor replaced for it. Its answer is the one read of the
 * computer the start decides on, under the bot's lifecycle lock.
 */
export async function pilotStartCheck(c: Context, container: Docker.Container | undefined) {
  const boot = c.req.header(BOOT_HEADER);
  if (!boot) return {};
  const info = container && (await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS)));
  return runs(info, boot) ? { info, boot } : { refused: pilotStopped(c) };
}

export const pilotStopped = (c: Context) => c.json(pilotRefusal, 409);

/**
 * The first start of a computer after a Pilot Stop turned it off: the same container starts
 * again as it is, with its files and the settings it already has, and is never replaced for a
 * changed setting; a later start applies those. A container that is no longer there is not
 * replaced either. When the container is no longer on that start, running or not, nothing is
 * touched: the answer names the start it is on, and the caller decides again. A usual stop
 * that came after Pilot's gave the bot's network back, so the container joins it again first.
 */
export async function pilotKeep(
  c: Context,
  container: Docker.Container | undefined,
  networkOwner: string,
  setup: (container: Docker.Container) => Promise<void>,
) {
  const keep = c.req.header(KEEP_HEADER);
  if (!keep) return undefined;
  const [id, boot] = keep.split(" ");
  const gone = () => c.json({ ok: false, error: "pilot_computer_gone" }, 409);
  if (!container || container.id !== id) return gone();
  const info = await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS));
  if (!info) return gone();
  if (info.State.Running || info.State.StartedAt !== boot)
    return c.json({ ok: false, error: "pilot_keep_stale", boot: info.State.StartedAt }, 409);
  await rejoinBotNetwork(container, info, networkOwner);
  await container.start();
  await setup(container);
  return c.json({ id: container.id, image: info.Config.Image, resumed: true, started: true });
}

/** Docker starts a container whose network was removed with no network, or not at all. */
async function rejoinBotNetwork(
  container: Docker.Container,
  info: Docker.ContainerInspectInfo,
  owner: string,
) {
  const botId = info.Config.Labels["rakazo.botId"];
  const name = containerNetworkName(info);
  if (!botId || name !== computerNetworkNameFor(botId)) return;
  const endpoint = info.NetworkSettings.Networks[name];
  const network = await inspectNetworkIfPresent(name);
  if (endpoint && network?.Id === endpoint.NetworkID) return;
  if (await reconnectBotComputer(container, botId, owner, Boolean(endpoint))) return;
  throw new Error("The computer could not join its network again.");
}

/** The current start of the bot's running computer. */
export async function pilotBoot(id: string, bot: string, space: string) {
  const info = await inspect(docker.getContainer(id), AbortSignal.timeout(CHECK_ANSWER_MS));
  if (!info || !isSecondfireContainer(info, bot, space) || !info.State.Running)
    return { ok: false };
  return { ok: true, boot: info.State.StartedAt };
}

/**
 * Turns off the bot's computer if it still runs this start; everything in it ends with it.
 * The container stays, with its files, and starts again later as it is. "Stopped" is
 * Docker's proof that the start no longer runs. Without that proof in time, or for a
 * computer that is not this bot's, the answer is not ok and Stop can be asked again. With
 * `check`, nothing is turned off: the answer only says whether the start already ended. With
 * `force`, Docker turns it off from outside, which needs no process in the computer; its
 * network stays connected. Pilot's own computer beside that start goes first, also when the bot's is
 * gone: without the proof that it is off nothing is called stopped. A start that never had one asks
 * Docker nothing more for it. `beside`: the server knows of a job of Pilot on this start. A computer of
 * Pilot's own never starts again, so it ended only once Docker does not know it any more.
 */
export async function stopPilotComputer(
  id: string,
  bot: string,
  space: string,
  boot: string,
  check = false,
  force = false,
  beside = false,
) {
  const container = docker.getContainer(id);
  let turnedOff = false;
  const ended = (info: Docker.ContainerInspectInfo | undefined) =>
    info ? !runs(info, boot) && !info.Config.Labels?.[PILOT_COMPUTER_LABEL] : FULL_ID.test(id);
  const turnOff = async (signal: AbortSignal) => {
    const before = await inspect(container, signal);
    if (before && !isSecondfireContainer(before, bot, space)) return false;
    const start = { id, boot, bot, space };
    const pilot = pilotMayBeBeside(start, beside);
    if (check)
      return ended(before) && !(pilot && (await withAbort(pilotBrowserBeside(start), signal)));
    if (pilot) await withAbort(stopPilotBrowser(start), signal);
    if (ended(before)) return true;
    if (!before) return false;
    if (force) {
      // Not given up at the time limit: under the bot's lock, so a stop Docker is late to
      // carry out never reaches a later start.
      turnedOff = true;
      endPilotRequests(id, boot);
      const outside = container.stop({ t: 2 }).catch(() => container.kill());
      await bestEffort("turn the Pilot computer off from outside", outside);
      return ended(await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS)));
    }
    const identity = await startIdentity(container, boot, signal);
    const exec = await withAbort(
      // Behind the start guard, so Docker launching it late never reaches a later start.
      // No library the bot's files can change is loaded into the shutdown.
      container.exec({
        Cmd: ["/bin/sh", "-c", START_GUARD, identity, "/bin/sh", "-c", TURN_OFF],
        Env: ["LD_PRELOAD="],
      }),
      signal,
    );
    // Docker's answer proves nothing, so it is not awaited: only the start ending is proof.
    void bestEffort("launch Pilot Stop in the computer", exec.start({ Detach: true }));
    turnedOff = true;
    // The start's requests end now: Docker reports the start ended only once no command's
    // output waits for a reader, and these requests could never go on anyway.
    endPilotRequests(id, boot);
    return pollUntil(async () => ended(await inspect(container, signal)), {
      intervalMs: STOP_LOOK_MS,
      timeoutMs: STOP_ANSWER_MS,
      signal,
      onTimeout: () => false,
    });
  };
  // The time limit runs from when Stop arrives: a lock held by a request Docker never answers
  // leaves Stop unconfirmed, and Stop does nothing once it gave up.
  const deadline = requestDeadline(STOP_ANSWER_MS, "Docker did not answer Stop.");
  const stop = withBotLifecycleLock(bot, async () => {
    if (deadline.signal.aborted || !(await turnOff(deadline.signal))) return { ok: false };
    endPilotRequests(id, boot);
    if (turnedOff) clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
    return { ok: true, stopped: true };
  });
  try {
    return await withAbort(stop, deadline.signal);
  } catch {
    void bestEffort("Pilot Stop after it gave up", stop);
    return { ok: false };
  } finally {
    deadline.dispose();
  }
}
