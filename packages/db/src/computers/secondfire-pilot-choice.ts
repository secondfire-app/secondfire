import type { SecondfirePilot } from "@rakazo/contracts";
import { ACTIVE_RUN_STATUSES, ClientError, isFreefallEnabled } from "@rakazo/core";
import { recordAuditEvent } from "../account/audit-events.js";
import { canManageBotAccessRecord } from "../bots/bot-access.js";
import type { Prisma, PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import {
  THREAD_LOCK_TRANSACTION_OPTIONS,
  TransactionConflictError,
  withTransactionRetry,
} from "../database/transaction-retry.js";
import { isSpaceOwner } from "../spaces/space-members.js";
import { isPrivateComputer, lockPilot, pilotOn } from "./secondfire-freefall-access.js";

type Actor = { spaceId: string; userId: string };
type PilotBot = { spaceId: string; botId: string };
/** An active run that began as a Pilot run, whichever member started it. */
type PilotRun = { id: string; threadId: string; userId: string };

class PilotNotOfferedError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "This installation does not offer Pilot. Whoever manages it can turn it on.",
      "secondfire_pilot_not_admitted",
    );
  }
}

class PilotPrivateComputerError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "Pilot needs a private computer for this bot. Choose “Private per bot” for its computer first.",
      "secondfire_pilot_private_required",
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
    select: { id: true, userId: true, computerId: true },
  });
  if (!bot) throw new IsolationError();
  if (!canManageBotAccessRecord(bot, actor.userId, await isSpaceOwner(db, actor)))
    throw new PilotManagerError();
  return bot;
}

/** Stop turns the computer off, so Pilot runs only on a Docker computer of this bot alone. */
async function ownComputer(
  db: PrismaClient,
  actor: Actor,
  bot: { id: string; userId: string; computerId: string | null },
) {
  const owner = { spaceId: actor.spaceId, userId: bot.userId, botId: bot.id };
  return Boolean(bot.computerId && (await isPrivateComputer(db, owner, bot.computerId, "docker")));
}

const activePilotRuns = (db: Pick<Prisma.TransactionClient, "$queryRaw">, bot: PilotBot) =>
  db.$queryRaw<PilotRun[]>`
    SELECT r.id, r."threadId", r."userId" FROM runs r
    JOIN secondfire_pilot_runs p ON p.run_id = r.id
    WHERE p.space_id = ${bot.spaceId} AND p.bot_id = ${bot.botId}
      AND r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[])
    ORDER BY r."threadId", r.id`;

/**
 * The bots whose computer never proved a Stop. One asked a moment ago is left out until its
 * outcome is known, unless the process that asked is gone.
 */
const unconfirmedStops = (db: PrismaClient, spaceId: string, botIds: string[]) =>
  db.$queryRaw<Array<{ botId: string; name: string; computerId: string }>>`
    SELECT DISTINCT b.id AS "botId", b.name, s.computer_id AS "computerId"
    FROM secondfire_pilot_burned_starts s
    JOIN bots b ON b.id = s.bot_id AND b."computerId" = s.computer_id
    WHERE s.space_id = ${spaceId} AND s.bot_id = ANY(${botIds}::text[]) AND s.proved_at IS NULL
      AND (s.created_at < now() - interval '30 seconds' OR EXISTS (
        SELECT 1 FROM secondfire_pilot_stop_runs r
        WHERE r.computer_id = s.computer_id AND r.boot = s.boot AND r.state = 'unconfirmed'))
    ORDER BY b.name, b.id`;

/** For a chat the caller may stop; the caller checks that. */
export async function readChatPilot(
  db: PrismaClient,
  chat: { spaceId: string; threadId: string; botIds: string[] },
) {
  return runAsSystem("read Pilot's work in a chat", async () => {
    const working = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM runs r JOIN secondfire_pilot_runs p ON p.run_id = r.id
      WHERE p.space_id = ${chat.spaceId} AND r."threadId" = ${chat.threadId}
        AND r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[]) LIMIT 1`;
    return {
      working: working.length > 0,
      unconfirmed: await unconfirmedStops(db, chat.spaceId, chat.botIds),
    };
  });
}

export async function readPilot(
  db: PrismaClient,
  actor: Actor,
  botId: string,
): Promise<SecondfirePilot> {
  return runAsSystem("read a bot's Pilot choice for its manager", async () => {
    const stored = await managedBot(db, actor, botId);
    const bot = { spaceId: actor.spaceId, botId };
    const [unconfirmed] = await unconfirmedStops(db, actor.spaceId, [botId]);
    return {
      botId,
      admitted: isFreefallEnabled(),
      ownComputer: await ownComputer(db, actor, stored),
      on: await pilotOn(db, bot),
      working: (await activePilotRuns(db, bot)).length > 0,
      unconfirmedComputerId: unconfirmed?.computerId ?? null,
    };
  });
}

export async function turnPilotOn(db: PrismaClient, actor: Actor, botId: string) {
  await runAsSystem("turn Pilot on for a bot's manager", async () => {
    const stored = await managedBot(db, actor, botId);
    if (!isFreefallEnabled()) throw new PilotNotOfferedError();
    if (!(await ownComputer(db, actor, stored))) throw new PilotPrivateComputerError();
    await db.$transaction(async (tx) => {
      if (!(await lockPilot(tx, { spaceId: actor.spaceId, botId }, "switch")))
        throw new IsolationError();
      await tx.$executeRaw`
        INSERT INTO secondfire_pilot_bots (space_id, bot_id, user_id)
        VALUES (${actor.spaceId}, ${botId}, ${actor.userId})
        ON CONFLICT DO NOTHING`;
    });
  });
  await recordChange(actor, botId, true);
}

/**
 * Turns Pilot off and, in the same transaction, hands `stop` every active run that began as a
 * Pilot run. Always allowed to a manager, even once the installation stopped offering Pilot.
 * The chats are locked before Pilot, as an answer holds its chat first; a run starts as a Pilot
 * run only under the Pilot lock, so none begins unseen.
 */
export async function turnPilotOff<T>(
  db: PrismaClient,
  actor: Actor,
  botId: string,
  stop: (tx: Prisma.TransactionClient, runs: PilotRun[]) => Promise<T>,
) {
  const bot = { spaceId: actor.spaceId, botId };
  const stopped = await runAsSystem("turn Pilot off for a bot's manager", async () => {
    await managedBot(db, actor, botId);
    return withTransactionRetry(() =>
      db.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM bots WHERE id = ${botId} AND "spaceId" = ${actor.spaceId} FOR KEY SHARE`;
        const seen = (await activePilotRuns(tx, bot)).map((run) => run.threadId);
        const chats = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM threads WHERE id = ANY(${seen}::text[]) ORDER BY id FOR UPDATE`;
        if (!(await lockPilot(tx, bot, "switch"))) throw new IsolationError();
        const runs = await activePilotRuns(tx, bot);
        if (runs.some((run) => !chats.some((chat) => chat.id === run.threadId)))
          throw new TransactionConflictError(
            "The bot just started new work. Turn Pilot off again.",
          );
        await tx.$executeRaw`
          DELETE FROM secondfire_pilot_bots
          WHERE space_id = ${actor.spaceId} AND bot_id = ${botId}`;
        return stop(tx, runs);
      }, THREAD_LOCK_TRANSACTION_OPTIONS),
    );
  });
  await recordChange(actor, botId, false);
  return stopped;
}

const recordChange = (actor: Actor, botId: string, on: boolean) =>
  recordAuditEvent({
    action: "secondfire.pilot.changed",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "bot", id: botId },
    metadata: { on },
  });
