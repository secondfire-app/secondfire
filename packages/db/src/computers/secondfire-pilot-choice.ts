import { randomUUID } from "node:crypto";
import type { PilotReceiver, SecondfirePilot } from "@secondfire/contracts";
import {
  ACTIVE_RUN_STATUSES,
  BACKGROUND_HELPER_TRIGGER,
  ClientError,
  isFreefallEnabled,
} from "@secondfire/core";
import { recordAuditEvent } from "../account/audit-events.js";
import { GUEST_ROLE } from "../billing/billing.js";
import { canManageBotAccessRecord } from "../bots/bot-access.js";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import {
  THREAD_LOCK_TRANSACTION_OPTIONS,
  TransactionConflictError,
  withTransactionRetry,
} from "../database/transaction-retry.js";
import { isSpaceOwner } from "../spaces/space-members.js";
import {
  isPrivateComputer,
  lockPilot,
  pilotActivation,
  pilotOn,
  startsWithPilot,
} from "./secondfire-freefall-access.js";

type Actor = { spaceId: string; userId: string };
type PilotBot = { spaceId: string; botId: string };
/** A receiver as the models say: whether it was accepted is read each time. */
export type FoundReceiver = Omit<PilotReceiver, "told">;
/** An active run and the chat it answers in: for a helper, the chat that asked for it. */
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

class PilotGuestError extends ClientError {
  constructor() {
    super(
      "FORBIDDEN",
      "Pilot is not available for guests or for their bots.",
      "secondfire_pilot_guest",
    );
  }
}

class PilotReceiversError extends ClientError {
  constructor() {
    super(
      "CONFLICT",
      "The bot's model changed meanwhile, so the images of Pilot's screen would go to someone else. Read the notice again.",
      "secondfire_pilot_receivers",
    );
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

const hasGuest = async (db: PrismaClient, spaceId: string, userIds: string[]) =>
  (await db.spaceMember.count({
    where: { spaceId, userId: { in: userIds }, member: { role: GUEST_ROLE } },
  })) > 0;

/** Stop turns the computer off, so Pilot runs only on a Docker computer of this bot alone. */
async function ownComputer(
  db: PrismaClient,
  actor: Actor,
  bot: { id: string; userId: string; computerId: string | null },
) {
  const owner = { spaceId: actor.spaceId, userId: bot.userId, botId: bot.id };
  return Boolean(bot.computerId && (await isPrivateComputer(db, owner, bot.computerId, "docker")));
}

const beganWithPilot = Prisma.sql`
  EXISTS (SELECT 1 FROM secondfire_pilot_runs p WHERE p.run_id = r.id)`;

/** The space's active runs that match, by chat, whichever member started them. */
const activeRuns = (
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  spaceId: string,
  matching: Prisma.Sql,
) =>
  db.$queryRaw<PilotRun[]>`
    SELECT r.id, COALESCE(m."threadId", r."threadId") AS "threadId", r."userId" FROM runs r
    LEFT JOIN messages m ON m.id = r."sourceMessageId" AND r.trigger = ${BACKGROUND_HELPER_TRIGGER}
    WHERE r."spaceId" = ${spaceId} AND r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[])
      AND ${matching}
    ORDER BY 2, r.id`;

/**
 * What ends as Pilot is turned off: every run that began as a Pilot run and every one waiting to
 * begin as one, which would otherwise start by itself with the normal tools.
 */
const runsToStop = (tx: Prisma.TransactionClient, { spaceId, botId }: PilotBot) =>
  activeRuns(
    tx,
    spaceId,
    Prisma.sql`r."botId" = ${botId}
      AND ((r."startedAt" IS NULL AND ${startsWithPilot()}) OR ${beganWithPilot})`,
  );

/**
 * The bots whose computer never proved a Stop. One asked a moment ago is left out until its
 * outcome is known, unless the process that asked is gone.
 */
const unconfirmedStops = (db: PrismaClient, spaceId: string, botIds: string[]) =>
  db.$queryRaw<Array<{ botId: string; name: string; computerId: string }>>`
    SELECT DISTINCT b.id AS "botId", b.name, s.computer_id AS "computerId"
    FROM secondfire_pilot_burned_starts s
    JOIN bots b ON b.id = s.bot_id AND b."computerId" = s.computer_id
      -- On a private bot everyone uses a computer of their own, so nobody can restart this one.
      AND b."conversationMode" <> 'private'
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
    // A helper works in a chat of its own, for the chat that asked for it.
    const working = await activeRuns(
      db,
      chat.spaceId,
      Prisma.sql`${beganWithPilot}
        AND (r."threadId" = ${chat.threadId} OR m."threadId" = ${chat.threadId})`,
    );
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
): Promise<Omit<SecondfirePilot, "receivers">> {
  return runAsSystem("read a bot's Pilot choice for its manager", async () => {
    const stored = await managedBot(db, actor, botId);
    const bot = { spaceId: actor.spaceId, botId };
    const [unconfirmed] = await unconfirmedStops(db, actor.spaceId, [botId]);
    return {
      botId,
      admitted:
        isFreefallEnabled() && !(await hasGuest(db, actor.spaceId, [actor.userId, stored.userId])),
      ownComputer: await ownComputer(db, actor, stored),
      on: await pilotOn(db, bot),
      working:
        (
          await activeRuns(
            db,
            actor.spaceId,
            Prisma.sql`r."botId" = ${botId} AND ${beganWithPilot}`,
          )
        ).length > 0,
      unconfirmedComputerId: unconfirmed?.computerId ?? null,
    };
  });
}

/**
 * Turns Pilot on for who receives the bot's screen now, or accepts someone new while it is on.
 * `accepted` are the keys the person was shown: refused when they leave out anyone new.
 */
export async function turnPilotOn(
  db: PrismaClient,
  actor: Actor,
  botId: string,
  receivers: () => Promise<FoundReceiver[]>,
  accepted: string[],
) {
  await runAsSystem("turn Pilot on for a bot's manager", async () => {
    const stored = await managedBot(db, actor, botId);
    if (!isFreefallEnabled()) throw new PilotNotOfferedError();
    if (await hasGuest(db, actor.spaceId, [actor.userId, stored.userId]))
      throw new PilotGuestError();
    if (!(await ownComputer(db, actor, stored))) throw new PilotPrivateComputerError();
    const keys = [...new Set((await receivers()).map(({ key }) => key))];
    const bot = { spaceId: actor.spaceId, botId };
    await db.$transaction(async (tx) => {
      if (!(await lockPilot(tx, bot, "switch"))) throw new IsolationError();
      const told = (await pilotActivation(tx, bot))?.told;
      if (keys.some((key) => !accepted.includes(key) && !told?.includes(key)))
        throw new PilotReceiversError();
      if (told && keys.every((key) => told.includes(key))) return;
      // A confirmation asked before, when fewer people received the screen, no longer holds.
      await tx.$executeRaw`
        DELETE FROM secondfire_pilot_bots WHERE space_id = ${bot.spaceId} AND bot_id = ${botId}`;
      await tx.$executeRaw`
        INSERT INTO secondfire_pilot_bots (space_id, bot_id, user_id, activation)
        VALUES (${bot.spaceId}, ${botId}, ${actor.userId},
          ${[randomUUID(), ...new Set([...(told ?? []), ...keys])].join(" ")})`;
      // A link to the screen from before does not know that a job may put another browser in its place.
      await tx.$executeRaw`
        UPDATE bots SET "screenGeneration" = "screenGeneration" + 1 WHERE id = ${botId}`;
    });
  });
  await recordChange(actor, botId, true);
}

/**
 * The run ends before its model sees anything: nobody accepted yet who would receive the screen.
 * Whether the same routine waited for that already.
 */
export async function holdPilotRun(db: Pick<PrismaClient, "$queryRaw">, runId: string) {
  const [held] = await db.$queryRaw<Array<{ again: boolean }>>`
    UPDATE secondfire_pilot_runs p SET computer = p.computer || '{"held": true}'::jsonb
    FROM runs r WHERE p.run_id = ${runId} AND r.id = p.run_id
    RETURNING COALESCE((
      SELECT e.computer ? 'held' FROM runs o LEFT JOIN secondfire_pilot_runs e ON e.run_id = o.id
      WHERE o."routineId" = r."routineId" AND o.id <> r.id
      ORDER BY o."createdAt" DESC, o.id DESC LIMIT 1), false) AS again`;
  return Boolean(held?.again);
}

/** Someone whose tasks use the bot, with the model chosen for them; null follows the bot. */
type PilotAsker = {
  userId: string;
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
};

/**
 * Everyone whose tasks would be Pilot runs of this bot: its owner, whoever asks here, the authors
 * of its routines, on pause or not, and whoever had a task held. A model given to a single task
 * counts until a later one goes through in the same chat. With `only`, that person alone.
 */
export const pilotAskers = (
  db: Pick<PrismaClient, "$queryRaw">,
  { spaceId, userId, botId }: PilotBot & Actor,
  only: boolean,
) =>
  db.$queryRaw<PilotAsker[]>`
    SELECT a."userId", a."modelProvider", a."modelId", a."thinkingLevel" FROM (
      SELECT 1 AS place, b."userId", NULL::text AS "modelProvider", NULL::text AS "modelId",
        NULL::text AS "thinkingLevel"
      FROM bots b WHERE b.id = ${botId} AND b."spaceId" = ${spaceId}
      UNION ALL
      SELECT 2, ${userId}::text, NULL, NULL, NULL
      UNION ALL
      SELECT 3, t."userId", t."modelProvider", t."modelId", t."thinkingLevel" FROM routines t
      WHERE t."botId" = ${botId} AND t."spaceId" = ${spaceId}
      UNION ALL
      SELECT 4, r."userId",
        CASE WHEN r."modelPinned" THEN r."modelProvider" END,
        CASE WHEN r."modelPinned" THEN r."modelId" END,
        CASE WHEN r."modelPinned" THEN r."thinkingLevel" END
      FROM secondfire_pilot_runs p JOIN runs r ON r.id = p.run_id
      WHERE p.space_id = ${spaceId} AND p.bot_id = ${botId} AND p.computer ? 'held'
        AND r."routineId" IS NULL
        AND NOT (r."modelPinned" AND EXISTS (
          SELECT 1 FROM secondfire_pilot_runs l JOIN runs n ON n.id = l.run_id
          WHERE n."threadId" = r."threadId" AND n."userId" = r."userId" AND n."botId" = r."botId"
            AND n."createdAt" > r."createdAt" AND NOT l.computer ? 'held'))
    ) a
    JOIN space_members m ON m."spaceId" = ${spaceId} AND m."userId" = a."userId"
    JOIN member o ON o."organizationId" = m."organizationId" AND o."userId" = m."userId"
    WHERE o.role <> ${GUEST_ROLE} AND (NOT ${only} OR a."userId" = ${userId})
    GROUP BY 1, 2, 3, 4 ORDER BY min(a.place), 1, 2, 3, 4`;

/** The bots of a chat with Pilot on, and whether the caller manages each. */
export async function chatPilotBots(db: PrismaClient, actor: Actor, botIds: string[]) {
  return runAsSystem("find a chat's bots with Pilot on", async () => {
    const rows = await db.bot.findMany({
      where: { id: { in: botIds }, spaceId: actor.spaceId, archivedAt: null },
      select: { id: true, name: true, userId: true },
      orderBy: { name: "asc" },
    });
    const found = await Promise.all(
      rows.map(async ({ id: botId, name, userId }) => {
        const activation = await pilotActivation(db, { spaceId: actor.spaceId, botId });
        return activation && { botId, name, userId, told: activation.told };
      }),
    );
    const on = found.filter((bot) => bot !== null);
    if (!on.length) return [];
    const spaceOwner = await isSpaceOwner(db, actor);
    return on.map((bot) => ({
      ...bot,
      manager: canManageBotAccessRecord(bot, actor.userId, spaceOwner),
    }));
  });
}

/**
 * Turns Pilot off and, in the same transaction, hands `stop` the bot's work: every active run
 * that began as a Pilot run or waits to begin as one, helpers included. Always allowed to a
 * manager, a guest included, even once the installation stopped offering Pilot.
 * The chats are locked before Pilot, as an answer holds its chat first; a run starts as a Pilot
 * run only under the Pilot lock, so none begins unseen.
 */
export async function turnPilotOff<T>(
  db: PrismaClient,
  actor: Actor,
  botId: string,
  stop: (tx: Prisma.TransactionClient, runs: PilotRun[]) => Promise<T>,
) {
  const stopped = await runAsSystem("turn Pilot off for a bot's manager", async () => {
    await managedBot(db, actor, botId);
    return endPilot(db, { spaceId: actor.spaceId, botId }, stop);
  });
  await recordChange(actor, botId, false);
  return stopped;
}

/** Turns Pilot off for a bot, whoever asked and may ask. */
export function endPilot<T>(
  db: PrismaClient,
  bot: PilotBot,
  stop: (tx: Prisma.TransactionClient, runs: PilotRun[]) => Promise<T>,
) {
  const { spaceId, botId } = bot;
  return withTransactionRetry(() =>
    db.$transaction(async (tx) => {
      await tx.$queryRaw`
          SELECT id FROM bots WHERE id = ${botId} AND "spaceId" = ${spaceId} FOR KEY SHARE`;
      const seen = (await runsToStop(tx, bot)).map((run) => run.threadId);
      const chats = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM threads WHERE id = ANY(${seen}::text[]) ORDER BY id FOR UPDATE`;
      if (!(await lockPilot(tx, bot, "switch"))) throw new IsolationError();
      const runs = await runsToStop(tx, bot);
      await tx.$executeRaw`
        DELETE FROM secondfire_pilot_bots WHERE space_id = ${spaceId} AND bot_id = ${botId}`;
      if (runs.some((run) => !chats.some((chat) => chat.id === run.threadId)))
        throw new TransactionConflictError("The bot just started new work. Turn Pilot off again.");
      return stop(tx, runs);
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
}

const recordChange = (actor: Actor, botId: string, on: boolean) =>
  recordAuditEvent({
    action: "secondfire.pilot.changed",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "bot", id: botId },
    metadata: { on },
  });

/** The bots of someone in an organization with work that began with Pilot. */
export const guestPilotBots = (
  db: Pick<PrismaClient, "$queryRaw">,
  guest: { organizationId: string; memberUserId: string },
) =>
  db.$queryRaw<PilotBot[]>`
    SELECT DISTINCT b."spaceId", b.id AS "botId" FROM bots b
    JOIN spaces s ON s.id = b."spaceId" AND s."organizationId" = ${guest.organizationId}
    JOIN runs r ON r."botId" = b.id AND r.status = ANY(${[...ACTIVE_RUN_STATUSES]}::text[])
    WHERE b."userId" = ${guest.memberUserId} AND ${beganWithPilot}`;
