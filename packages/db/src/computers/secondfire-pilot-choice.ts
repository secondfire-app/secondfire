import { randomUUID } from "node:crypto";
import type { PilotReceiver, SecondfirePilot } from "@rakazo/contracts";
import {
  ACTIVE_RUN_STATUSES,
  BACKGROUND_HELPER_TRIGGER,
  ClientError,
  isFreefallEnabled,
} from "@rakazo/core";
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
      "The bot's model changed meanwhile, so the images of its screen would go to someone else. Read the notice again.",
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
 * What ends as Pilot is turned off: every run that began as a Pilot run and, while it was on,
 * whatever has not started, which would otherwise start by itself with the normal tools.
 */
const runsToStop = (tx: Prisma.TransactionClient, { spaceId, botId }: PilotBot, on: boolean) =>
  activeRuns(
    tx,
    spaceId,
    Prisma.sql`r."botId" = ${botId} AND ((${on} AND r."startedAt" IS NULL) OR ${beganWithPilot})`,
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
    });
  });
  await recordChange(actor, botId, true);
}

/** The run ends before its model sees anything, and leaves whom nobody accepted yet. */
export const holdPilotRun = (
  db: Pick<PrismaClient, "$executeRaw">,
  runId: string,
  untold: FoundReceiver[],
) =>
  db.$executeRaw`
    UPDATE secondfire_pilot_runs SET computer = computer || ${JSON.stringify({ untold })}::jsonb
    WHERE run_id = ${runId}`;

/** Whom the bot's last Pilot run would have reached: a member's own model or a task's. */
export async function heldPilotReceivers(db: Pick<PrismaClient, "$queryRaw">, bot: PilotBot) {
  const [last] = await db.$queryRaw<Array<{ untold: FoundReceiver[] | null }>>`
    SELECT computer->'untold' AS untold FROM secondfire_pilot_runs
    WHERE space_id = ${bot.spaceId} AND bot_id = ${bot.botId}
    ORDER BY created_at DESC, run_id LIMIT 1`;
  return last?.untold ?? [];
}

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
 * that began as a Pilot run, its helpers and whatever has not started yet. Always allowed to a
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
      const seen = (await runsToStop(tx, bot, true)).map((run) => run.threadId);
      const chats = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM threads WHERE id = ANY(${seen}::text[]) ORDER BY id FOR UPDATE`;
      if (!(await lockPilot(tx, bot, "switch"))) throw new IsolationError();
      const removed = await tx.$executeRaw`
        DELETE FROM secondfire_pilot_bots WHERE space_id = ${spaceId} AND bot_id = ${botId}`;
      const runs = await runsToStop(tx, bot, removed > 0 && isFreefallEnabled());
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
