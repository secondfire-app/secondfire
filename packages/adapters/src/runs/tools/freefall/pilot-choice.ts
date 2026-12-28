import { ClientError, freefallOnceOnly, isFreefallProposedAction } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { freefallAccess } from "@secondfire/db";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import {
  ENGINE_STOPPED,
  PILOT_GUEST,
  PILOT_OFF,
  PILOT_ON_LATER,
  PRIVATE_REQUIRED,
} from "./secondfire-engine.prompt.js";

const CLOSED = { guest: PILOT_GUEST, later: PILOT_ON_LATER, off: PILOT_OFF };

class PilotClosedError extends ClientError {
  constructor(why: keyof typeof CLOSED) {
    super("CONFLICT", CLOSED[why], `secondfire_pilot_${why}`);
  }
}

/**
 * The bot's computer, for whatever in a run uses it. Asked again once a slow start ends, as Pilot
 * may have been turned on meanwhile.
 */
export async function openForRun<T>(
  deps: { prisma: PrismaClient },
  run: { id: string; spaceId: string; userId: string; botId: string },
  computer: { ready?: T; get(): Promise<T> },
): Promise<T> {
  const check = async () => {
    const closed = await freefallAccess.pilotClosedTo(deps.prisma, run);
    if (closed) throw new PilotClosedError(closed);
  };
  await check();
  if (computer.ready) return computer.ready;
  const started = await computer.get();
  await check();
  return started;
}

// Recheck person, space, bot and computer before every computer action, so
// turning Pilot off or moving a bot takes effect on the next step.
export async function pilotRefusal(
  ctx: RunContext,
  name: string,
  args: Record<string, unknown>,
  computerTools: ReadonlySet<string>,
  pilotNeeded = true,
) {
  const sensitive = freefallOnceOnly(name);
  if (!sensitive && !computerTools.has(name) && !isFreefallProposedAction(name, args)) return;
  const owner = ctx.run;
  const db = ctx.deps.prisma;
  const ruled = await freefallAccess.underPilot(db, owner);
  // A script can make many changes to a page. No Pilot proposal can bind those actions.
  if (ruled && name === "browser_run") return refusal("freefall_stopped", ENGINE_STOPPED);
  const stored = ctx.computer?.stored;
  const home = stored?.scope === "dedicated" && stored.homeKey;
  // A Pilot bot's private computer stays closed to other bots, and a Pilot bot
  // stays off the private computers of others.
  if (
    !sensitive &&
    home &&
    home !== owner.botId &&
    (ruled || (await freefallAccess.underPilot(db, { spaceId: owner.spaceId, botId: home })))
  )
    return refusal("freefall_private_required", PRIVATE_REQUIRED);
  const closed = sensitive ? null : await freefallAccess.pilotClosedTo(db, owner);
  if (closed) return refusal(`secondfire_pilot_${closed}`, CLOSED[closed]);
  const replays = ctx.tools.approvedReplays;
  const key = replays.nextToolName() === name ? replays.nextIdempotencyKey() : undefined;
  const approved = key
    ? await db.externalEffect.findUnique({
        where: { idempotencyKey: key },
        select: { id: true, createdAt: true, status: true, kind: true, runId: true },
      })
    : null;
  if (
    key &&
    (sensitive || (ruled && ["browser_act", "computer_act", "pilot_work"].includes(name))) &&
    (approved?.status !== "approved" || approved.kind !== name || approved.runId !== ctx.runId)
  )
    return refusal("freefall_stopped", ENGINE_STOPPED);
  if (approved && !(await freefallAccess.pilotConfirmationValid(db, owner, approved)))
    return refusal("secondfire_pilot_off", PILOT_OFF);
  if (sensitive || !ruled) return;
  if (
    ctx.bot.id !== owner.botId ||
    ctx.context.botId !== owner.botId ||
    ctx.context.spaceId !== owner.spaceId ||
    ctx.context.userId !== owner.userId ||
    ctx.context.runId !== ctx.runId
  )
    return refusal("freefall_stopped", ENGINE_STOPPED);
  if (!pilotNeeded) return;
  if (!(await freefallAccess.pilotOn(db, owner))) return refusal("secondfire_pilot_off", PILOT_OFF);
}

// A started session keeps going only while the activation it began under lasts. With `receiver`,
// only an activation that accepted this service counts.
export async function pilotSession(ctx: Pick<RunContext, "deps" | "run">, receiver?: string) {
  const read = async () => {
    const activation = await freefallAccess.pilotActivation(ctx.deps.prisma, ctx.run);
    return activation && (!receiver || activation.told.includes(receiver)) ? activation.id : null;
  };
  const start = await read();
  return async () => start !== null && start === (await read());
}
