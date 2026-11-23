import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";

/**
 * Koala fork, memoria: «Risposta scritta in Chiedi alla memoria» (23/11/2026), experimental. One
 * switch per space, off by default (migration 29990135000000). Off, «Chiedi alla memoria» shows
 * the places found. On, it also writes a short answer, after a check of its own
 * (packages/adapters/src/koala-memory-check.ts). The database decides who changes it.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaMemoryAnswerScope = { spaceId: string; userId: string };

/**
 * The owner and the company administrators change it, by their own request; never a guest of
 * the organization. The same question the table's policies ask (koala_practice_space_manager),
 * in the caller's context, so the app never offers a switch the database then refuses.
 */
export async function koalaMemoryAnswerMayManage(
  db: Db,
  scope: KoalaMemoryAnswerScope,
): Promise<boolean> {
  const [row] = await db.$queryRaw<Array<{ ok: boolean | null }>>`
    SELECT (koala_practice_space_manager(${scope.spaceId}) AND koala_practice_person_request())
      AS ok`;
  return row?.ok === true;
}

/**
 * Whether the space's switch is on, read as the system: when any member asks the memory the
 * answer must not depend on who asks. A space without a row is off.
 */
export async function koalaMemoryAnswerEnabled(
  prisma: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<boolean> {
  const [row] = await runAsSystem(
    "koala memory answer: whether the space's switch is on",
    () =>
      prisma.$queryRaw<Array<{ enabled: boolean }>>`
      SELECT enabled FROM koala_memory_answer_settings WHERE "spaceId" = ${spaceId}`,
  );
  return row?.enabled === true;
}

/** Only the owner and the company administrators turn it on or off. */
export async function setKoalaMemoryAnswer(
  db: Db,
  scope: KoalaMemoryAnswerScope,
  enabled: boolean,
): Promise<void> {
  if (!(await koalaMemoryAnswerMayManage(db, scope)))
    throw new ClientError(
      "FORBIDDEN",
      "Solo il proprietario e gli amministratori possono cambiare la risposta scritta.",
    );
  await db.$executeRaw`INSERT INTO koala_memory_answer_settings
      ("spaceId", enabled, "updatedByUserId")
    VALUES (${scope.spaceId}, ${enabled}, ${scope.userId})
    ON CONFLICT ("spaceId") DO UPDATE SET enabled = EXCLUDED.enabled,
      "updatedByUserId" = EXCLUDED."updatedByUserId"`;
}
