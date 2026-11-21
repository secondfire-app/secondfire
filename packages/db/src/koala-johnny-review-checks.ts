import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: the checks of a space. The daily one at
 * 07:00, the direction's own (johnny-revisione.sh), and a check asked now: from the button in
 * Labs (owner and administrators) or from a chat («@Johnny controlla le chat»). A check asked now
 * reaches the bridge on the topic it already follows (trigger of migration 29990127010000); at
 * most one every 15 minutes per space. Written as the system, after the API's checks.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;

export const KOALA_JOHNNY_CHECK_EVERY_MS = 15 * 60 * 1000;
/** A check nobody finished within this time counts as failed: the bridge did not answer. */
export const KOALA_JOHNNY_CHECK_STALE_MS = 30 * 60 * 1000;
/** The prefix of a check asked now on the bridge's topic; the rest is the check's id. */
export const KOALA_JOHNNY_CHECK_EVENT = "review:";

export type KoalaJohnnyReviewCheckSource = "button" | "mention" | "daily" | "script";
export type KoalaJohnnyReviewCheck = {
  id: string;
  spaceId: string;
  source: KoalaJohnnyReviewCheckSource;
  requestedByUserId: string | null;
  status: "requested" | "running" | "done" | "failed";
  requestedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  coveredFrom: Date | null;
  coveredTo: Date | null;
  chats: number | null;
  turns: number | null;
};

/** A check was asked less than 15 minutes ago: the next one may be asked from `nextAt`. */
export class KoalaJohnnyCheckWaitError extends Error {
  readonly nextAt: Date;
  constructor(nextAt: Date) {
    super("A check of the chats was asked less than 15 minutes ago");
    this.name = "KoalaJohnnyCheckWaitError";
    this.nextAt = nextAt;
  }
}

const COLUMNS = `id, "spaceId", source, "requestedByUserId", status, "requestedAt", "startedAt",
  "finishedAt", "coveredFrom", "coveredTo", chats, turns`;

/** Ask for a check now. One at a time per space: two requests at once still make one. */
export function koalaJohnnyReviewAsk(
  prisma: Db,
  scope: { spaceId: string; userId: string },
  source: "button" | "mention",
  now = new Date(),
): Promise<KoalaJohnnyReviewCheck> {
  return runAsSystem("koala johnny review: a check asked now", () =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`koala-johnny-review:${scope.spaceId}`}))::text`;
      const [last] = await tx.$queryRaw<Array<{ requestedAt: Date }>>`
        SELECT "requestedAt" FROM koala_johnny_review_checks
        WHERE "spaceId" = ${scope.spaceId} AND source IN ('button', 'mention')
        ORDER BY "requestedAt" DESC LIMIT 1`;
      const nextAt = last
        ? new Date(new Date(last.requestedAt).getTime() + KOALA_JOHNNY_CHECK_EVERY_MS)
        : null;
      if (nextAt && nextAt > now) throw new KoalaJohnnyCheckWaitError(nextAt);
      const [row] = await tx.$queryRawUnsafe<KoalaJohnnyReviewCheck[]>(
        `INSERT INTO koala_johnny_review_checks (id, "spaceId", source, "requestedByUserId")
         VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
        randomUUID(),
        scope.spaceId,
        source,
        scope.userId,
      );
      return row!;
    }),
  );
}

/**
 * A check starts: the one asked now (by its id, still waiting or already started), or a new
 * daily or direction's check. Null when the asked check is not there or already over. Its
 * `startedAt` is the database's clock, as the switch's stamp: the review reads up to it.
 */
export function koalaJohnnyReviewStart(
  prisma: Pick<PrismaClient, "$queryRawUnsafe">,
  scope: { spaceId: string; userId: string },
  input: { checkId?: string; source: "daily" | "script" },
): Promise<KoalaJohnnyReviewCheck | null> {
  return runAsSystem("koala johnny review: a check starts", async () => {
    const [row] = input.checkId
      ? await prisma.$queryRawUnsafe<KoalaJohnnyReviewCheck[]>(
          `UPDATE koala_johnny_review_checks SET status = 'running', "startedAt" = clock_timestamp()
           WHERE id = $1 AND "spaceId" = $2 AND status IN ('requested', 'running')
           RETURNING ${COLUMNS}`,
          input.checkId,
          scope.spaceId,
        )
      : await prisma.$queryRawUnsafe<KoalaJohnnyReviewCheck[]>(
          `INSERT INTO koala_johnny_review_checks
             (id, "spaceId", source, "requestedByUserId", status, "startedAt")
           VALUES ($1, $2, $3, $4, 'running', clock_timestamp()) RETURNING ${COLUMNS}`,
          randomUUID(),
          scope.spaceId,
          input.source,
          scope.userId,
        );
    return row ?? null;
  });
}

/** What a started check covered: the hours it read and how many chats and turns it found. */
export function koalaJohnnyReviewCovered(
  prisma: Pick<PrismaClient, "$executeRaw">,
  spaceId: string,
  checkId: string,
  covered: { from: Date; to: Date; chats: number; turns: number },
): Promise<number> {
  return runAsSystem(
    "koala johnny review: what a check covered",
    () =>
      prisma.$executeRaw`UPDATE koala_johnny_review_checks SET "coveredFrom" = ${covered.from},
      "coveredTo" = ${covered.to}, chats = ${covered.chats}, turns = ${covered.turns}
      WHERE id = ${checkId} AND "spaceId" = ${spaceId}`,
  );
}

/** The bridge handed the report to the direction (done), or could not (failed). */
export function koalaJohnnyReviewFinish(
  prisma: Pick<PrismaClient, "$executeRaw">,
  spaceId: string,
  checkId: string,
  ok: boolean,
): Promise<number> {
  const status = ok ? "done" : "failed";
  return runAsSystem(
    "koala johnny review: a check is over",
    () =>
      prisma.$executeRaw`UPDATE koala_johnny_review_checks SET status = ${status},
      "finishedAt" = clock_timestamp()
      WHERE id = ${checkId} AND "spaceId" = ${spaceId} AND status IN ('requested', 'running')`,
  );
}

/** Up to where the last finished check read: the next one starts there if it is more recent. */
export async function koalaJohnnyReviewLastCovered(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<Date | null> {
  const [row] = await runAsSystem(
    "koala johnny review: where the last check stopped",
    () =>
      prisma.$queryRaw<Array<{ to: Date | null }>>`
      SELECT max("coveredTo") AS "to" FROM koala_johnny_review_checks
      WHERE "spaceId" = ${spaceId} AND status = 'done'`,
  );
  return row?.to ? new Date(row.to) : null;
}

/** The space's last check of any kind, and when the last one was asked now. */
export async function koalaJohnnyReviewLatest(
  prisma: Pick<PrismaClient, "$queryRawUnsafe">,
  spaceId: string,
): Promise<{ last: KoalaJohnnyReviewCheck | null; lastAskedAt: Date | null }> {
  return runAsSystem("koala johnny review: the space's last check", async () => {
    const [last] = await prisma.$queryRawUnsafe<KoalaJohnnyReviewCheck[]>(
      `SELECT ${COLUMNS} FROM koala_johnny_review_checks WHERE "spaceId" = $1
       ORDER BY "requestedAt" DESC LIMIT 1`,
      spaceId,
    );
    const [asked] = await prisma.$queryRawUnsafe<Array<{ requestedAt: Date }>>(
      `SELECT "requestedAt" FROM koala_johnny_review_checks
       WHERE "spaceId" = $1 AND source IN ('button', 'mention')
       ORDER BY "requestedAt" DESC LIMIT 1`,
      spaceId,
    );
    return { last: last ?? null, lastAskedAt: asked ? new Date(asked.requestedAt) : null };
  });
}

/** Checks asked now that still wait for the bridge: one by id, or all the recent ones. */
export function koalaJohnnyReviewWaiting(
  prisma: Pick<PrismaClient, "$queryRawUnsafe">,
  spaceId: string,
  id?: string,
): Promise<KoalaJohnnyReviewCheck[]> {
  const since = new Date(Date.now() - KOALA_JOHNNY_CHECK_STALE_MS);
  return runAsSystem("koala johnny review: checks waiting for the bridge", () =>
    prisma.$queryRawUnsafe<KoalaJohnnyReviewCheck[]>(
      `SELECT ${COLUMNS} FROM koala_johnny_review_checks
       WHERE "spaceId" = $1 AND status = 'requested' AND "requestedAt" > $2
         AND ($3::text IS NULL OR id = $3)
       ORDER BY "requestedAt" ASC LIMIT 5`,
      spaceId,
      since,
      id ?? null,
    ),
  );
}
