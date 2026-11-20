import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, chat di pratica, blocco D: «Invita il commercialista» from a practice. The company's
 * consultant invitation stays the existing one; this remembers the practice it was for, and the
 * consultant takes it (`koala_practice_claim_invites`) once they belong to the company.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export const KOALA_PRACTICE_INVITE_DAYS = 14;
export type KoalaPracticeInviteView = {
  id: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  invitedByName: string | null;
};

export const koalaInviteEmail = (email: string) => email.trim().toLowerCase();

/**
 * The company's consultant with this email, if they already belong to it (active assignment).
 * Read narrowly as the system: assignments are otherwise readable only by the owner. The caller
 * has already checked that the person manages a practice of this company.
 */
export async function koalaCompanyConsultantByEmail(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  email: string,
): Promise<string | null> {
  const [row] = await runAsSystem(
    "koala practice chat: the company's consultant with this email",
    () => db.$queryRaw<Array<{ userId: string }>>`
      SELECT a."consultantId" AS "userId" FROM koala_consultant_assignments a
        JOIN "user" u ON u.id = a."consultantId"
        JOIN koala_consultant_accounts k ON k."userId" = a."consultantId"
      WHERE a."spaceId" = ${spaceId} AND a."removedAt" IS NULL
        AND lower(btrim(u.email)) = ${koalaInviteEmail(email)}
      LIMIT 1`,
  );
  return row?.userId ?? null;
}

/** The id of the company's invitation behind a token, to keep the two together. */
export async function koalaConsultantInviteId(
  db: Pick<PrismaClient, "$queryRaw">,
  tokenHash: string,
): Promise<string | null> {
  const [row] = await runAsSystem(
    "koala practice chat: the company invitation just created",
    () => db.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_consultant_invites WHERE "tokenHash" = ${tokenHash}`,
  );
  return row?.id ?? null;
}

/** Remember that `email` is invited to this practice. A second invitation replaces the first. */
export async function inviteKoalaPracticeConsultant(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string; email: string; consultantInviteId: string | null },
): Promise<void> {
  const email = koalaInviteEmail(input.email);
  try {
    await db.$executeRaw`UPDATE koala_practice_invites SET "cancelledAt" = CURRENT_TIMESTAMP
      WHERE "practiceId" = ${input.practiceId} AND email = ${email}
        AND "claimedAt" IS NULL AND "cancelledAt" IS NULL`;
    await db.$executeRaw`INSERT INTO koala_practice_invites
        (id, "spaceId", "practiceId", email, "consultantInviteId", "invitedByUserId", "expiresAt")
      VALUES (${randomUUID()}, ${scope.spaceId}, ${input.practiceId}, ${email},
        ${input.consultantInviteId}, ${scope.userId},
        CURRENT_TIMESTAMP + make_interval(days => ${KOALA_PRACTICE_INVITE_DAYS}))`;
  } catch {
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  }
}

/** Invitations of the practice still waiting for the consultant: for who manages it. */
export function listKoalaPracticeInvites(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaPracticeInviteView[]> {
  return db.$queryRaw<KoalaPracticeInviteView[]>`
    SELECT i.id, i.email, i."createdAt", i."expiresAt", NULLIF(btrim(u.name), '') AS "invitedByName"
    FROM koala_practice_invites i LEFT JOIN "user" u ON u.id = i."invitedByUserId"
    WHERE i."practiceId" = ${practiceId} AND i."spaceId" = ${scope.spaceId}
      AND i."claimedAt" IS NULL AND i."cancelledAt" IS NULL AND i."expiresAt" > CURRENT_TIMESTAMP
    ORDER BY i."createdAt" DESC, i.id LIMIT 50`;
}

export async function cancelKoalaPracticeInvite(
  db: Tx,
  scope: KoalaPracticeScope,
  input: { practiceId: string; inviteId: string },
): Promise<void> {
  const changed =
    await db.$executeRaw`UPDATE koala_practice_invites SET "cancelledAt" = CURRENT_TIMESTAMP
    WHERE id = ${input.inviteId} AND "practiceId" = ${input.practiceId} AND "spaceId" = ${scope.spaceId}
      AND "claimedAt" IS NULL AND "cancelledAt" IS NULL`;
  if (!changed) throw new KoalaPracticeError("NOT_FOUND", "Invito non trovato");
}

/** The consultant of this context takes the practices they were invited to; how many. */
export async function claimKoalaPracticeInvites(db: Tx): Promise<number> {
  const [row] = await db.$queryRaw<Array<{ claimed: number }>>`
    SELECT koala_practice_claim_invites() AS claimed`;
  return row?.claimed ?? 0;
}
