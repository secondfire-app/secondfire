import { ClientError } from "@rakazo/core";
import { recordAuditEvent } from "../account/audit-events.js";
import { canManageBotAccessRecord } from "../bots/bot-access.js";
import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import { isSpaceOwner } from "../spaces/space-members.js";
import { enabledForBot, lockPilot, pilotOn } from "./secondfire-freefall-access.js";

type Actor = { spaceId: string; userId: string };

class PilotNotAdmittedError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "This bot is not part of the Pilot trial on this server.",
      "secondfire_pilot_not_admitted",
    );
  }
}

class PilotManagerError extends ClientError {
  constructor() {
    super("FORBIDDEN", "Only the bot's owner or a space owner can turn Pilot on or off.");
  }
}

async function managedBot(db: PrismaClient, actor: Actor, botId: string) {
  const bot = await db.bot.findFirst({
    where: { id: botId, spaceId: actor.spaceId, archivedAt: null },
    select: { id: true, userId: true },
  });
  if (!bot) throw new IsolationError();
  if (!canManageBotAccessRecord(bot, actor.userId, await isSpaceOwner(db, actor)))
    throw new PilotManagerError();
}

export async function readPilot(db: PrismaClient, actor: Actor, botId: string) {
  return runAsSystem("read a bot's Pilot choice for its manager", async () => {
    await managedBot(db, actor, botId);
    const bot = { spaceId: actor.spaceId, botId };
    return { botId, admitted: enabledForBot(bot), on: await pilotOn(db, bot) };
  });
}

export async function setPilot(db: PrismaClient, actor: Actor, botId: string, on: boolean) {
  await runAsSystem("save a bot's Pilot choice for its manager", async () => {
    await managedBot(db, actor, botId);
    // Turning off always works, so an owner can stop a bot even after the list changed.
    if (on && !enabledForBot({ spaceId: actor.spaceId, botId })) throw new PilotNotAdmittedError();
    await db.$transaction(async (tx) => {
      if (!(await lockPilot(tx, { spaceId: actor.spaceId, botId }, "switch")))
        throw new IsolationError();
      if (on)
        await tx.$executeRaw`
          INSERT INTO secondfire_pilot_bots (space_id, bot_id, user_id)
          VALUES (${actor.spaceId}, ${botId}, ${actor.userId})
          ON CONFLICT DO NOTHING
        `;
      else
        await tx.$executeRaw`
          DELETE FROM secondfire_pilot_bots WHERE space_id = ${actor.spaceId} AND bot_id = ${botId}
        `;
    });
  });
  await recordAuditEvent({
    action: "secondfire.pilot.changed",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "bot", id: botId },
    metadata: { on },
  });
  return readPilot(db, actor, botId);
}
