import { requestDeadline, withAbort } from "@rakazo/core";
import type Docker from "dockerode";
import type { Context, MiddlewareHandler } from "hono";
import { docker } from "../context.js";
import { isRakazoContainer } from "../identity.js";
import { withBotLifecycleLock } from "../locks.js";
import { computerScreenBoots, computerScreens } from "../screens.js";
import { clearComputerScreenRegistry } from "../supervisor-logic.js";
import {
  CHECK_ANSWER_MS,
  endPilotRequests,
  inspect,
  pilotRequest,
  pilotRequestSignal,
  runs,
  track,
} from "./pilot-work.js";

const BOOT_HEADER = "x-rakazo-pilot-boot";
/** Docker's grace before it kills the computer. */
const STOP_GRACE_S = 2;
/** How long Stop waits for Docker in all, so a Docker that never answers frees the bot's lock. */
const STOP_ANSWER_MS = 12_000;

const pilotRefusal = { ok: false, error: "pilot_computer_stopped" } as const;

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

/** The current start of the bot's running computer. */
export async function pilotBoot(id: string, bot: string, space: string) {
  const info = await inspect(docker.getContainer(id), AbortSignal.timeout(CHECK_ANSWER_MS));
  if (!info || !isRakazoContainer(info, bot, space) || !info.State.Running) return { ok: false };
  return { ok: true, boot: info.State.StartedAt };
}

/** The one Docker stop of a computer while it is in flight, even after Stop stopped waiting. */
const stopping = new Map<string, Promise<void>>();

/**
 * Docker's stop, with its short grace before Docker kills the computer. Only one is in flight
 * per computer, and the computer does not start again until Docker answered it.
 */
function stopOnce(id: string, container: Docker.Container, boot: string) {
  const current = stopping.get(id);
  if (current) return current;
  const call = container
    .stop({ t: STOP_GRACE_S })
    .then(
      () => endPilotRequests(id, boot),
      (error: unknown) => {
        // Docker answers 304 for a computer that stopped meanwhile.
        if ((error as { statusCode?: number })?.statusCode !== 304) throw error;
        endPilotRequests(id, boot);
      },
    )
    .finally(() => {
      stopping.delete(id);
      clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
    });
  stopping.set(id, track(id, call));
  return call;
}

/**
 * Turns off the bot's computer if it still runs this start: everything in it ends with it.
 * "Stopped" is Docker's proof that the start no longer runs. Without that proof in time, or
 * for a computer that is not this bot's, the answer is not ok and Stop can be asked again.
 */
export async function stopPilotComputer(id: string, bot: string, space: string, boot: string) {
  const container = docker.getContainer(id);
  const turnOff = async (signal: AbortSignal) => {
    const before = await inspect(container, signal);
    if (before && !isRakazoContainer(before, bot, space)) return { ok: false };
    if (runs(before, boot)) await withAbort(stopOnce(id, container, boot), signal);
    if (runs(await inspect(container, signal), boot)) return { ok: false };
    endPilotRequests(id, boot);
    return { ok: true, stopped: true };
  };
  try {
    return await withBotLifecycleLock(bot, async () => {
      const deadline = requestDeadline(STOP_ANSWER_MS, "Docker did not answer Stop.");
      try {
        return await turnOff(deadline.signal);
      } finally {
        deadline.dispose();
      }
    });
  } catch {
    return { ok: false };
  }
}
