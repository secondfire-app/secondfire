import type { SandboxProvider } from "@secondfire/adapter-kit";
import {
  lostComputerDiskUpdate,
  PilotComputerGoneError,
  pilotStopTouched,
  turnOffBurnedStarts,
} from "@secondfire/adapters";
import type { Actor, ComputerStatus } from "@secondfire/contracts";
import { FreefallBootReplySchema } from "@secondfire/contracts";
import { transaction } from "@secondfire/db";
import type { RouterDeps } from "../router.js";
import type { getComputerBot } from "./computer-control.js";
import { restartComputer } from "./computer-force-restart.js";

type Bot = Awaited<ReturnType<typeof getComputerBot>>;

/**
 * "Restart computer". After a Pilot Stop the same computer starts again, with its temporary
 * files: Docker turns the stopped start off from outside, so a full computer stops too, and the
 * network stays connected. Only when that computer is no longer there does a new one start from
 * the personal folder, and the answer says its temporary files are gone.
 */
export async function restartPilotComputer(
  deps: RouterDeps,
  actor: Actor,
  bot: Bot,
  expectedComputerId: string,
  bootNow: () => Promise<ComputerStatus>,
): Promise<ComputerStatus & { temporaryFilesLost?: true }> {
  const { computer } = bot;
  if (!computer || !(await pilotStopTouched(deps.prisma, computer.id)))
    return restartComputer(deps, actor, bot, expectedComputerId, bootNow);
  const stop: SandboxProvider["stop"] = async (ref, context, options) => {
    await turnOffBurnedStarts(deps, computer.id, true);
    const running = await deps.sandbox.pageBrowser?.(ref, { command: "freefall_boot" }, context);
    // It started again since that Stop, so this is a restart like any other.
    if (FreefallBootReplySchema.safeParse(running).success)
      return deps.sandbox.stop(ref, context, options);
  };
  const sandbox = new Proxy(deps.sandbox, {
    get(target, key) {
      if (key === "stop") return stop;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  let temporaryFilesLost = false;
  const status = await restartComputer(
    { ...deps, sandbox },
    actor,
    bot,
    expectedComputerId,
    async () => {
      try {
        return await bootNow();
      } catch (error) {
        if (!(error instanceof PilotComputerGoneError) || !(await forgetMachine(deps, computer)))
          throw error;
        temporaryFilesLost = true;
        return bootNow();
      }
    },
  );
  await deps.events.publishSpaceChange?.(actor.spaceId, "runs");
  return temporaryFilesLost ? { ...status, temporaryFilesLost } : status;
}

/** Whether a new machine may start in place of the lost one, whose disk held nothing unsaved. */
async function forgetMachine(deps: RouterDeps, computer: NonNullable<Bot["computer"]>) {
  return transaction(deps.prisma, async (tx) => {
    const data = await lostComputerDiskUpdate(tx, computer, { control: "release" });
    if (data.providerRef !== null) return false;
    const cleared = await tx.computer.updateMany({
      where: {
        id: computer.id,
        providerRef: computer.providerRef,
        state: { in: ["stopped", "error"] },
        maintenanceId: null,
      },
      data,
    });
    return cleared.count === 1;
  });
}
