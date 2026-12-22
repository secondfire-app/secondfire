import type Docker from "dockerode";
import type { MiddlewareHandler } from "hono";
import { docker } from "../context.js";
import { isRakazoContainer } from "../identity.js";
import { withBotLifecycleLock } from "../locks.js";
import { computerScreenBoots, computerScreens } from "../screens.js";
import { clearComputerScreenRegistry } from "../supervisor-logic.js";

/** Docker's grace before it kills the computer. */
const STOP_GRACE_S = 2;
/** How long a stopped computer's next start waits for its Pilot requests to end. */
const REQUESTS_END_MS = 60_000;

/** Pilot requests let through on a computer's current start, by container. */
const admitted = new Map<string, { count: number; ended: Array<() => void> }>();

async function inspect(container: Docker.Container) {
  try {
    return await container.inspect();
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 404) return undefined;
    throw error;
  }
}

const runs = (info: Docker.ContainerInspectInfo | undefined, boot: string) =>
  Boolean(info?.State.Running && info.State.StartedAt === boot);

/**
 * A Pilot run's request names the computer start it began on. Once that start ended, by
 * Stop or otherwise, the request gets 409: it never reaches a computer started since, even
 * after this process restarted, because the proof is Docker's.
 */
export const pilotBootGate: MiddlewareHandler = async (c, next) => {
  const boot = c.req.header("x-rakazo-pilot-boot");
  if (!boot) return next();
  const id = c.req.param("id") ?? "";
  const entry = admitted.get(id) ?? { count: 0, ended: [] };
  admitted.set(id, entry);
  entry.count += 1;
  try {
    // Without Docker's answer the request fails too: it never reaches the computer.
    const current = await inspect(docker.getContainer(id));
    if (!runs(current, boot)) return c.json({ ok: false, error: "pilot_computer_stopped" }, 409);
    await next();
  } finally {
    entry.count -= 1;
    if (!entry.count) {
      admitted.delete(id);
      for (const resolve of entry.ended) resolve();
    }
  }
};

/**
 * Before a stopped computer starts again: requests let through on its earlier start end
 * first, so one between two of its own steps never goes on with the new start.
 */
export function pilotRequestsEnded(id: string) {
  const entry = admitted.get(id);
  if (!entry) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Pilot requests still running on this computer")),
      REQUESTS_END_MS,
    );
    entry.ended.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** The current start of the bot's running computer. */
export async function pilotBoot(id: string, bot: string, space: string) {
  const info = await docker.getContainer(id).inspect();
  if (!isRakazoContainer(info, bot, space) || !info.State.Running) return { ok: false };
  return { ok: true, boot: info.State.StartedAt };
}

/**
 * Turns off the bot's computer if it still runs this start: everything in it ends with it.
 * "Stopped" is Docker's proof that the start no longer runs. Without that proof, or for a
 * computer that is not this bot's, the answer is not ok and Stop can be asked again.
 */
export async function stopPilotComputer(id: string, bot: string, space: string, boot: string) {
  try {
    return await withBotLifecycleLock(bot, async () => {
      const container = docker.getContainer(id);
      const before = await inspect(container);
      if (before && !isRakazoContainer(before, bot, space)) return { ok: false };
      if (runs(before, boot)) {
        await container.stop({ t: STOP_GRACE_S }).catch(async (error) => {
          // Docker answers 304 for a computer that stopped meanwhile.
          if ((error as { statusCode?: number })?.statusCode !== 304) await container.kill();
        });
        clearComputerScreenRegistry(computerScreens, computerScreenBoots, id);
      }
      return runs(await inspect(container), boot) ? { ok: false } : { ok: true, stopped: true };
    });
  } catch {
    return { ok: false };
  }
}
