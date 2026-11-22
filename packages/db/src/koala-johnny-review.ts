import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: «Johnny legge le chat per trovare
 * errori». One switch per space, off by default (migration 29990127010000). The database decides
 * who changes it; the reviewer's reads run as the system only after the API's own checks
 * (apps/api/src/koala-johnny-review.ts): Johnny's account, the installation's Johnny, the switch on.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaJohnnyReviewScope = { spaceId: string; userId: string };

export type KoalaJohnnyReviewSetting = {
  enabled: boolean;
  /** When the switch last turned on: the automatic review never reads turns before it. */
  enabledAt: Date | null;
  updatedByUserId: string | null;
  updatedAt: Date | null;
};

const OFF: KoalaJohnnyReviewSetting = {
  enabled: false,
  enabledAt: null,
  updatedByUserId: null,
  updatedAt: null,
};

/**
 * The owner and the company administrators change it; everyone else only reads it. Never a guest
 * of the organization, even one listed among the administrators: the table's policies say so
 * (koala_practice_space_manager), and this asks the database the same question in the caller's
 * context, so the app never offers a switch the database then refuses.
 * 22/11/2026, prova dal vivo: the looser check here (the company role alone) showed the switch
 * to an administrator who is a guest, and turning it answered an internal server error.
 */
export async function koalaJohnnyReviewMayManage(
  db: Db,
  scope: KoalaJohnnyReviewScope,
): Promise<boolean> {
  const [row] = await db.$queryRaw<Array<{ ok: boolean | null }>>`
    SELECT (koala_practice_space_manager(${scope.spaceId}) AND koala_practice_person_request())
      AS ok`;
  return row?.ok === true;
}

/**
 * The switch of a space, read as the system: every member of the space, guests included, must see
 * the line that says Johnny reads the chat, so the answer cannot depend on who asks.
 */
export async function getKoalaJohnnyReview(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<KoalaJohnnyReviewSetting> {
  const [row] = await runAsSystem(
    "koala johnny review: whether the space's switch is on",
    () =>
      prisma.$queryRaw<KoalaJohnnyReviewSetting[]>`
      SELECT enabled, "enabledAt", "updatedByUserId", "updatedAt"
      FROM koala_johnny_review_settings WHERE "spaceId" = ${spaceId}`,
  );
  return row ?? OFF;
}

/** Only the owner and the company administrators turn it on or off, by their own request. */
export async function setKoalaJohnnyReview(
  db: Db,
  scope: KoalaJohnnyReviewScope,
  enabled: boolean,
): Promise<void> {
  if (!(await koalaJohnnyReviewMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono cambiare la revisione di Johnny.",
    );
  // The database stamps enabledAt itself (koala_johnny_review_stamp).
  await db.$executeRaw`INSERT INTO koala_johnny_review_settings
      ("spaceId", enabled, "updatedByUserId")
    VALUES (${scope.spaceId}, ${enabled}, ${scope.userId})
    ON CONFLICT ("spaceId") DO UPDATE SET enabled = EXCLUDED.enabled,
      "updatedByUserId" = EXCLUDED."updatedByUserId"`;
}

export type KoalaJohnnyReviewCaseInput = {
  /** The turn's id, or `msg:<id>` for a person's message that started no turn. */
  turnKey: string;
  runId: string | null;
  messageId: string | null;
  threadId: string;
  signals: readonly string[];
};

/** The turns of these keys already handed to the direction in an earlier daily report. */
export async function koalaJohnnyReviewDeliveredKeys(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  keys: readonly string[],
): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const rows = await runAsSystem(
    "koala johnny review: turns already reported",
    () =>
      prisma.$queryRaw<Array<{ turnKey: string }>>`
      SELECT "turnKey" FROM koala_johnny_reviews WHERE "spaceId" = ${spaceId}
        AND "turnKey" = ANY(${[...keys]}::text[]) AND "deliveredAt" IS NOT NULL`,
  );
  return new Set(rows.map((row) => row.turnKey));
}

/**
 * Remember the turns of a report that is about to be handed over, one row per turn, and give
 * back each row's id by turn key. A turn already reported keeps its row untouched.
 */
export async function koalaJohnnyReviewRecord(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  cases: readonly KoalaJohnnyReviewCaseInput[],
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const item of cases) {
    const [row] = await runAsSystem(
      "koala johnny review: a turn with a problem",
      () =>
        prisma.$queryRaw<Array<{ id: string }>>`INSERT INTO koala_johnny_reviews
          (id, "spaceId", "turnKey", "turnRunId", "turnMessageId", "chatThreadId", signals)
        VALUES (${randomUUID()}, ${spaceId}, ${item.turnKey}, ${item.runId}, ${item.messageId},
          ${item.threadId}, ${[...item.signals]}::text[])
        ON CONFLICT ("spaceId", "turnKey") DO UPDATE SET signals = EXCLUDED.signals
          WHERE koala_johnny_reviews."deliveredAt" IS NULL
        RETURNING id`,
    );
    if (row) ids.set(item.turnKey, row.id);
  }
  return ids;
}

/** The bridge handed these turns to the direction: no later report repeats them. */
export function koalaJohnnyReviewMarkDelivered(
  prisma: Pick<PrismaClient, "$executeRaw">,
  spaceId: string,
  ids: readonly string[],
): Promise<number> {
  if (!ids.length) return Promise.resolve(0);
  return runAsSystem(
    "koala johnny review: turns handed to the direction",
    () =>
      prisma.$executeRaw`UPDATE koala_johnny_reviews SET "deliveredAt" = now()
      WHERE "spaceId" = ${spaceId} AND id = ANY(${[...ids]}::text[]) AND "deliveredAt" IS NULL`,
  );
}
