import { requestDeadline, withAbort } from "@rakazo/core";
import type Docker from "dockerode";
import type { Context, MiddlewareHandler } from "hono";
import { docker } from "../context.js";
import { isRakazoContainer } from "../identity.js";
import { withBotLifecycleLock } from "../locks.js";
import { computerScreenBoots, computerScreens } from "../screens.js";
import { clearComputerScreenRegistry } from "../supervisor-logic.js";
import { admit, CHECK_ANSWER_MS, inspect, pilotRequest, runs } from "./pilot-work.js";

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
  const release = admit(id);
  try {
    // Without Docker's answer the request fails too: it never reaches the computer.
    const current = await inspect(docker.getContainer(id), AbortSignal.timeout(CHECK_ANSWER_MS));
    if (!runs(current, boot)) return c.json(pilotRefusal, 409);
    await pilotRequest.run({ id, boot }, next);
  } finally {
    release();
  }
};

/**
 * A Pilot run asks for its computer again only on the start it began on: once that start
 * ended, the computer is not started again for it.
 */
export async function pilotStartRefused(c: Context, container: Docker.Container | undefined) {
  const boot = c.req.header(BOOT_HEADER);
  if (!boot) return;
  const current = container && (await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS)));
  return runs(current, boot) ? undefined : c.json(pilotRefusal, 409);
}

/** The current start of the bot's running computer. */
export async function pilotBoot(id: string, bot: string, space: string) {
  const info = await inspect(docker.getContainer(id), AbortSignal.timeout(CHECK_ANSWER_MS));
  if (!info || !isRakazoContainer(info, bot, space) || !info.State.Running) return { ok: false };
  return { ok: true, boot: info.State.StartedAt };
}

/**
 * Turns off the bot's computer if it still runs this start: everything in it ends with it.
 * "Stopped" is Docker's proof that the start no longer runs. Without that proof in time, or
 * for a computer that is not this bot's, the answer is not ok and Stop can be asked again.
 */
export async function stopPilotComputer(id: string, bot: string, space: string, boot: string) {
  const turnOff = async (signal: AbortSignal) => {
    const container = docker.getContainer(id);
    const before = await inspect(container, signal);
    if (before && !isRakazoContainer(before, bot, space)) return { ok: false };
    if (runs(before, boot)) {
      await withAbort(container.stop({ t: STOP_GRACE_S }), signal).catch(async (error) => {
        // Docker answers 304 for a computer that stopped meanwhile.
        if ((error as { statusCode?: number })?.statusCode !== 304)
          await withAbort(container.kill(), signal);
      });
      clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
    }
    return runs(await inspect(container, signal), boot)
      ? { ok: false }
      : { ok: true, stopped: true };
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
