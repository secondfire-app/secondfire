import { isFreefallProposedAction } from "@rakazo/core";
import { freefallAccess } from "@rakazo/db";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import { ENGINE_STOPPED, PILOT_OFF, PRIVATE_REQUIRED } from "./secondfire-engine.prompt.js";

// Recheck person, space, bot and computer before every computer action, so
// turning Pilot off or moving a bot takes effect on the next step.
export async function pilotRefusal(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  computerTools: ReadonlySet<string>,
) {
  if (!computerTools.has(name) && !isFreefallProposedAction(name, args)) return;
  const owner = ctx.run;
  const admitted = freefallAccess.enabledForBot(owner);
  const stored = ctx.computer?.stored;
  const home = stored?.scope === "dedicated" && stored.homeKey;
  // A listed bot's private computer stays closed to other bots, and a listed bot
  // stays off the private computers of others.
  if (
    home &&
    home !== owner.botId &&
    (admitted || freefallAccess.enabledForBot({ spaceId: owner.spaceId, botId: home }))
  )
    return refusal("freefall_private_required", PRIVATE_REQUIRED);
  if (!admitted) return;
  if (
    ctx.bot.id !== owner.botId ||
    ctx.context.botId !== owner.botId ||
    ctx.context.spaceId !== owner.spaceId ||
    ctx.context.userId !== owner.userId ||
    ctx.context.runId !== ctx.runId
  )
    return refusal("freefall_stopped", ENGINE_STOPPED);
  if (!(await freefallAccess.pilotOn(ctx.deps.prisma, owner)))
    return refusal("secondfire_pilot_off", PILOT_OFF);
}
