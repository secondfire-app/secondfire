import type { KoalaJohnnyChatStatus } from "@rakazo/contracts";
import {
  KOALA_JOHNNY_STATUS_CONFIRM_MS,
  KOALA_JOHNNY_STATUS_EVENT,
  koalaJohnnyCleanNote,
  koalaJohnnyStatusExpired,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { IsolationError } from "./database/scope.js";
import { KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS } from "./koala-johnny-follow.js";
import { appendEventInTransaction } from "./threads/events.js";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026), asked by the owner. The state of a case
 * for the direction, shown in the chat it came from: arrived, handed over by the bridge, a note
 * of the direction. The moments are the database's; migration 29990131000000 lets only Johnny's
 * own account change them, and only while the case is open.
 */
export type KoalaJohnnyStatusScope = { spaceId: string; userId: string };
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

/** The bridge beats every 20 seconds at most: silent for this long, it is not connected. */
export const KOALA_JOHNNY_BRIDGE_ALIVE_SECONDS = 45;

/** Johnny's account is following the cases live, on this connection. Written as the system. */
export function koalaJohnnyBridgeSeen(
  prisma: Db,
  scope: KoalaJohnnyStatusScope,
  connection: string,
): Promise<number> {
  return runAsSystem(
    "koala johnny: the bridge is connected",
    () =>
      prisma.$executeRaw`UPDATE koala_support_people
      SET "bridgeSeenAt" = CURRENT_TIMESTAMP, "bridgeConnection" = ${connection}
      WHERE "spaceId" = ${scope.spaceId} AND "userId" = ${scope.userId}`,
  );
}

/** The live stream of this connection ended. A newer connection of the account stays. */
export function koalaJohnnyBridgeGone(
  prisma: Db,
  scope: KoalaJohnnyStatusScope,
  connection: string,
): Promise<number> {
  return runAsSystem(
    "koala johnny: the bridge left",
    () =>
      prisma.$executeRaw`UPDATE koala_support_people
      SET "bridgeSeenAt" = NULL, "bridgeConnection" = NULL
      WHERE "spaceId" = ${scope.spaceId} AND "userId" = ${scope.userId}
        AND "bridgeConnection" = ${connection}`,
  );
}

/** Whether the direction's bridge of this company is connected right now. */
export function koalaJohnnyBridgeConnected(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<boolean> {
  return runAsSystem("koala johnny: whether the bridge is connected", async () => {
    const [row] = await prisma.$queryRaw<Array<{ connected: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM koala_support_people p WHERE p."spaceId" = ${spaceId}
        AND p."bridgeSeenAt" > CURRENT_TIMESTAMP
          - make_interval(secs => ${KOALA_JOHNNY_BRIDGE_ALIVE_SECONDS})) AS connected`;
    return row?.connected === true;
  });
}

type CaseState = { status: string; deliveredAt: Date | null };

/** Why an update of an open case changed nothing: it is not there, or it is closed. */
async function refuse(db: Db, scope: KoalaJohnnyStatusScope, id: string): Promise<never> {
  const [row] = await db.$queryRaw<CaseState[]>`
    SELECT status, "deliveredAt" FROM koala_support_requests
    WHERE id = ${id} AND "spaceId" = ${scope.spaceId}`;
  if (!row) throw new IsolationError();
  throw new ClientError("CONFLICT", "The case is already closed");
}

/**
 * The bridge handed the case to the direction. The first confirmation stays; confirming again
 * changes nothing and says so. Runs as the caller: the database refuses anyone but Johnny.
 */
export async function koalaJohnnyMarkDelivered(
  db: Db,
  scope: KoalaJohnnyStatusScope,
  id: string,
): Promise<{ deliveredAt: Date; changed: boolean }> {
  const changed = await db.$executeRaw`UPDATE koala_support_requests
    SET "deliveredAt" = CURRENT_TIMESTAMP
    WHERE id = ${id} AND "spaceId" = ${scope.spaceId} AND status = 'open'
      AND "deliveredAt" IS NULL`;
  const [row] = await db.$queryRaw<CaseState[]>`
    SELECT status, "deliveredAt" FROM koala_support_requests
    WHERE id = ${id} AND "spaceId" = ${scope.spaceId}`;
  if (!row) throw new IsolationError();
  if (!row.deliveredAt) throw new ClientError("CONFLICT", "The case is already closed");
  return { deliveredAt: row.deliveredAt, changed: changed === 1 };
}

/**
 * A short note of what the direction is doing with an open case. The direction holds the case
 * when it writes one, so the note also confirms the hand-over. Wakes nobody, writes no message.
 */
export async function koalaJohnnySetStatusNote(
  db: Db,
  scope: KoalaJohnnyStatusScope,
  input: { id: string; note: string },
): Promise<{ note: string }> {
  const note = koalaJohnnyCleanNote(input.note);
  if (!note) throw new ClientError("BAD_REQUEST", "The note has no readable text");
  const changed = await db.$executeRaw`UPDATE koala_support_requests
    SET "statusNote" = ${note}, "lastActivityAt" = CURRENT_TIMESTAMP,
      "deliveredAt" = COALESCE("deliveredAt", CURRENT_TIMESTAMP)
    WHERE id = ${input.id} AND "spaceId" = ${scope.spaceId} AND status = 'open'`;
  if (changed !== 1) await refuse(db, scope, input.id);
  return { note };
}

/**
 * The direction read an open case that needs no answer: it closes without a message, by who
 * read it, so its line does not stay in the chat saying Johnny has not answered.
 */
export async function koalaJohnnySettleCase(
  db: Db,
  scope: KoalaJohnnyStatusScope,
  id: string,
): Promise<void> {
  const changed = await db.$executeRaw`UPDATE koala_support_requests
    SET status = 'closed', "repliedByUserId" = ${scope.userId}
    WHERE id = ${id} AND "spaceId" = ${scope.spaceId} AND status = 'open'`;
  if (changed !== 1) await refuse(db, scope, id);
}

type StatusRow = {
  id: string;
  kind: string;
  status: string;
  createdAt: Date;
  deliveredAt: Date | null;
  lastActivityAt: Date | null;
  statusNote: string | null;
  now: Date;
};

/**
 * The state of the chat's latest case, as whoever reads the chat sees it: null when the latest
 * case is closed, older than a day, or there is none. Read as the system after the check that
 * the person in `scope` reads this chat of this company; nothing else of the case comes back.
 */
export function koalaJohnnyChatStatus(
  prisma: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaJohnnyStatusScope,
  threadId: string,
): Promise<{ status: KoalaJohnnyChatStatus | null; now: Date }> {
  return runAsSystem("koala johnny: the state of a chat's case, for a reader", async () => {
    const [thread] = await prisma.$queryRaw<Array<{ readable: boolean; now: Date }>>`
      SELECT koala_can_read_thread(t.id, ${scope.userId}) AS readable,
        CURRENT_TIMESTAMP::timestamp(3) AS now
      FROM threads t WHERE t.id = ${threadId} AND t."spaceId" = ${scope.spaceId}`;
    if (!thread?.readable) throw new IsolationError();
    const [row] = await prisma.$queryRaw<StatusRow[]>`
      SELECT r.id, r.kind, r.status, r."createdAt", r."deliveredAt", r."lastActivityAt",
        r."statusNote", CURRENT_TIMESTAMP::timestamp(3) AS now
      FROM koala_support_requests r
      WHERE r."spaceId" = ${scope.spaceId} AND r."chatThreadId" = ${threadId}
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT 1`;
    const now = new Date(row?.now ?? thread.now);
    if (row?.status !== "open") return { status: null, now };
    const createdAt = new Date(row.createdAt).getTime();
    if (koalaJohnnyStatusExpired(createdAt, now.getTime())) return { status: null, now };
    // A message of a followed chat is handed over when its short window closes.
    const windowMs = row.kind === "follow" ? KOALA_JOHNNY_FOLLOW_WINDOW_SECONDS * 1_000 : 0;
    const [bridge] = row.deliveredAt
      ? [{ connected: true }]
      : await prisma.$queryRaw<Array<{ connected: boolean }>>`
          SELECT EXISTS (SELECT 1 FROM koala_support_people p WHERE p."spaceId" = ${scope.spaceId}
            AND p."bridgeSeenAt" > CURRENT_TIMESTAMP
              - make_interval(secs => ${KOALA_JOHNNY_BRIDGE_ALIVE_SECONDS})) AS connected`;
    return {
      now,
      status: {
        caseId: row.id,
        createdAt: new Date(row.createdAt).toISOString(),
        confirmBy: new Date(createdAt + windowMs + KOALA_JOHNNY_STATUS_CONFIRM_MS).toISOString(),
        deliveredAt: row.deliveredAt ? new Date(row.deliveredAt).toISOString() : null,
        lastActivityAt: row.lastActivityAt ? new Date(row.lastActivityAt).toISOString() : null,
        note: row.statusNote,
        bridgeConnected: bridge?.connected === true,
      },
    };
  });
}

/**
 * Whether the chat's latest case for Johnny is an open call: a person's «@Johnny» or an agent's
 * call, not older than a day. Asked as the system for a turn of the chat's agent, which is told
 * only this yes or no (koalaJohnnyOpenCaseInstruction): it replaces what the fixed note «Johnny
 * ha ricevuto il messaggio» told the agent while it was written in the chat. A message of a
 * followed chat never had that note and is not counted here.
 */
export function koalaJohnnyChatHasOpenCall(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  threadId: string,
): Promise<boolean> {
  return runAsSystem("koala johnny: whether a chat has an open call", async () => {
    const [row] = await prisma.$queryRaw<
      Array<{ kind: string; status: string; createdAt: Date; now: Date }>
    >`
      SELECT r.kind, r.status, r."createdAt", CURRENT_TIMESTAMP::timestamp(3) AS now
      FROM koala_support_requests r
      WHERE r."spaceId" = ${spaceId} AND r."chatThreadId" = ${threadId}
      ORDER BY r."createdAt" DESC, r.id DESC LIMIT 1`;
    if (row?.status !== "open" || (row.kind !== "mention" && row.kind !== "agent")) return false;
    return !koalaJohnnyStatusExpired(
      new Date(row.createdAt).getTime(),
      new Date(row.now).getTime(),
    );
  });
}

/**
 * Tells the chat of a case that its state changed: one thread.meta event that names the case and
 * carries nothing else. Whoever has the chat open asks for the state again, with their own
 * rights. Written as the system: Johnny's account does not write in a person's private chat.
 * Returns where to notify, or null when the case has no chat left.
 */
export function koalaJohnnyAnnounceStatus(
  prisma: PrismaClient,
  spaceId: string,
  caseId: string,
): Promise<{ threadId: string; seq: number } | null> {
  return runAsSystem("koala johnny: the state of a case changed", () =>
    prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ threadId: string | null; botId: string | null }>>`
        SELECT r."chatThreadId" AS "threadId", t."botId"
        FROM koala_support_requests r
        LEFT JOIN threads t ON t.id = r."chatThreadId" AND t."spaceId" = r."spaceId"
        WHERE r.id = ${caseId} AND r."spaceId" = ${spaceId}`;
      if (!row?.threadId) return null;
      const event = await appendEventInTransaction(tx, {
        spaceId,
        threadId: row.threadId,
        // A group event names no agent; the thread id is the group's neutral identity.
        botId: row.botId ?? row.threadId,
        type: "thread.meta",
        payload: { [KOALA_JOHNNY_STATUS_EVENT]: caseId },
      });
      return { threadId: row.threadId, seq: event.seq };
    }),
  );
}
