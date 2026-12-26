import type { ComputerRef } from "@rakazo/adapter-kit";
import { pilotRef, wakeableComputerRef } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { isFreefallEnabled } from "@rakazo/core";
import type { ScreenCapabilityScope } from "@rakazo/core/node/screen-capability";
import { addScreenProxyCapability } from "@rakazo/core/node/screen-capability";
import type { PrismaClient } from "@rakazo/db";
import { pilotBrowserOn, runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";
import { computerScreenContext, withViewOnly } from "./computer-control.js";

type Watched = Parameters<typeof wakeableComputerRef>[1] & {
  id: string;
  screenGeneration: number;
  controlLeaseId: string | null;
};

const browserOn = async (prisma: PrismaClient, computerId: string, viewer?: string) =>
  isFreefallEnabled() && viewer ? pilotBrowserOn(prisma, computerId, viewer) : undefined;

/**
 * While a job of Pilot is on, the person whose job it is watches Pilot's browser where they always watch the
 * bot's screen. Undefined when there is none: then it is the bot's screen, as ever. Nobody else sees Pilot's.
 */
export async function pilotScreenLink(
  { prisma, sandbox, env }: Pick<RouterDeps, "prisma" | "sandbox" | "env">,
  actor: Actor,
  bot: { id: string; screenGeneration: number },
  computer: Watched,
) {
  const browser = await browserOn(prisma, computer.id, actor.userId);
  if (!browser) return;
  const session = await sandbox
    .connectScreen(
      pilotRef(await wakeableComputerRef(prisma, computer), browser),
      { view: "stream", interactive: false },
      await computerScreenContext(prisma, actor, computer.id, bot.id, "screen"),
    )
    .catch((error: unknown) => {
      getLogger().warn("computer.pilot_screen_failed", { error });
    });
  if (session?.url)
    return {
      url: addScreenProxyCapability(
        withViewOnly(session.url, true),
        env.screenProxySecret,
        env.webOrigin,
        {
          botId: bot.id,
          computerId: computer.id,
          botGeneration: bot.screenGeneration,
          computerGeneration: computer.screenGeneration,
          controlLeaseId: computer.controlLeaseId,
          viewer: actor.userId,
          pilot: browser.id,
        },
        undefined,
        session.headers,
        session.tunnel,
      ),
    };
  // That it does not answer says nothing of the bot's computer. Unless the job is over, nobody is shown another screen.
  return (await browserOn(prisma, computer.id, actor.userId)) && { url: null };
}

/** The computer to take a still picture of, for this person. */
export async function pilotPictured(
  prisma: PrismaClient,
  { userId }: Actor,
  computer: { id: string },
  ref: ComputerRef,
) {
  const browser = await browserOn(prisma, computer.id, userId);
  return browser ? pilotRef(ref, browser) : ref;
}

/** Whether a link to watch still leads where its person should look now. Asked again every second. */
export const pilotLinkHolds = (prisma: PrismaClient, scope: ScreenCapabilityScope) =>
  runAsSystem("check which browser a screen link shows", async () => {
    const browser = await browserOn(prisma, scope.computerId, scope.viewer);
    return browser?.id === scope.pilot;
  });
