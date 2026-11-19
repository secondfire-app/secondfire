import { createHash, randomUUID } from "node:crypto";
import type { KoalaLessonKnownData, KoalaLessonPrivacy } from "@rakazo/core";
import { koalaLessonPrivacy } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaApprovalChannel } from "./koala-approvals.js";
import { recordKoalaApproval } from "./koala-approvals.js";
import { revokeKoalaMemory } from "./koala-memory-derivations.js";
import type { KoalaMemoryRef } from "./koala-memory-facts.js";
import { linkKoalaMemory } from "./koala-memory-facts.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 5 blocco C: lessons. Born proposed, from «Correggi e ricorda» or from
 * a practice; confirmed by an authorized person by name; active for everyone only with a clean
 * check and a passed exam; private to its practice when it names a client. The text is a
 * derivation of memoria fase 2, so a revocation follows the derivation table.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$queryRawUnsafe" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$queryRawUnsafe">;

export const KOALA_LESSON_MAX_CHARS = 1_000;
export type KoalaLessonView = {
  id: string;
  practiceId: string | null;
  derivationId: string | null;
  checkId: string | null;
  botId: string | null;
  proposedByUserId: string | null;
  content: string;
  contentSha256: string;
  origin: "person" | "agent";
  scope: "common" | "practice";
  status: "proposed" | "active" | "rejected" | "revoked";
  privacy: "unchecked" | "clean" | "client_data";
  privacyReasons: string[];
  examPassed: boolean | null;
  exam: Record<string, unknown> | null;
  examReason: string | null;
  approvalId: string | null;
  activatedAt: Date | null;
  createdAt: Date;
};

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala lessons|koala memory|koala approvals|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  throw error;
}

/**
 * What belongs to the company's clients, read narrowly as the system for the check written in
 * code: names of clients and people, titles of practices and sources, values of facts. It never
 * leaves the server; only the codes of what was found are kept.
 */
export async function koalaLessonKnownData(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
): Promise<KoalaLessonKnownData> {
  return runAsSystem("koala lessons: what a lesson must not carry", async () => {
    const open = (
      table: Parameters<typeof koalaText>[1],
      id: string,
      column: string,
      value: string | null,
    ) =>
      value === null
        ? Promise.resolve(null)
        : koalaText(db, table, id, spaceId).open(column, value);
    const clients = await db.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT id, name FROM koala_clients WHERE "spaceId" = ${spaceId}`;
    const practices = await db.$queryRaw<Array<{ id: string; title: string }>>`
      SELECT id, title FROM koala_practices WHERE "spaceId" = ${spaceId}`;
    const sources = await db.$queryRaw<Array<{ id: string; title: string }>>`
      SELECT id, title FROM koala_sources WHERE "spaceId" = ${spaceId}`;
    const facts = await db.$queryRaw<Array<{ id: string; value: string | null }>>`
      SELECT id, value FROM koala_memory_facts WHERE "spaceId" = ${spaceId} AND "practiceId" IS NOT NULL`;
    const people = await db.$queryRaw<Array<{ name: string | null }>>`
      SELECT u.name FROM "user" u WHERE u.id IN (
        SELECT m."userId" FROM space_members m WHERE m."spaceId" = ${spaceId}
        UNION SELECT pm."userId" FROM koala_practice_members pm WHERE pm."spaceId" = ${spaceId})`;
    const all = <T>(items: Promise<T>[]) => Promise.all(items);
    return {
      clientNames: (
        await all(clients.map((c) => open("koala_clients", c.id, "name", c.name)))
      ).filter((v): v is string => Boolean(v)),
      practiceTitles: (
        await all(practices.map((p) => open("koala_practices", p.id, "title", p.title)))
      ).filter((v): v is string => Boolean(v)),
      sourceTitles: (
        await all(sources.map((s) => open("koala_sources", s.id, "title", s.title)))
      ).filter((v): v is string => Boolean(v)),
      factValues: (
        await all(facts.map((f) => open("koala_memory_facts", f.id, "value", f.value)))
      ).filter((v): v is string => Boolean(v)),
      personNames: people.map((p) => p.name ?? "").filter(Boolean),
    };
  });
}

export async function koalaCheckLessonText(
  db: Pick<PrismaClient, "$queryRaw">,
  spaceId: string,
  text: string,
): Promise<KoalaLessonPrivacy> {
  return koalaLessonPrivacy(text, await koalaLessonKnownData(db, spaceId));
}

async function readLessons(tx: Tx, scope: KoalaPracticeScope, ids?: readonly string[]) {
  const rows = await tx.$queryRawUnsafe<Array<KoalaLessonView & { spaceId: string }>>(
    `SELECT l.id, l."spaceId", l."practiceId", l."derivationId", l."checkId", l."botId", l."proposedByUserId",
       l.content, l."contentSha256", l.origin, l.scope, l.status, l.privacy, l."privacyReasons",
       l."examPassed", l.exam, l."examReason", l."approvalId", l."activatedAt", l."createdAt"
     FROM koala_lessons l WHERE l."spaceId" = $1 AND ($2::text[] IS NULL OR l.id = ANY($2::text[]))
     ORDER BY l."createdAt", l.id LIMIT 500`,
    scope.spaceId,
    ids ? [...ids] : null,
  );
  return Promise.all(
    rows.map(async ({ spaceId, ...row }) => ({
      ...row,
      content: await koalaText(tx, "koala_lessons", row.id, spaceId).open("content", row.content),
    })),
  );
}

/**
 * A proposed lesson. The check in code decides where it may live: a clean one can be proposed
 * for everyone; one that names a client stays private to its practice, or, with no practice,
 * stays a proposal that never becomes active.
 */
export async function proposeKoalaLesson(
  db: Db,
  scope: KoalaPracticeScope,
  input: {
    text: string;
    origin: "person" | "agent";
    practiceId?: string | null;
    checkId?: string | null;
    botId?: string | null;
    from?: readonly KoalaMemoryRef[];
  },
): Promise<KoalaLessonView> {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text || text.length > KOALA_LESSON_MAX_CHARS)
    throw new KoalaPracticeError("BAD_REQUEST", "Testo della lezione non valido");
  const privacy = await koalaCheckLessonText(db, scope.spaceId, text);
  const practiceId = input.practiceId ?? null;
  const lessonScope = privacy.clean || !practiceId ? "common" : "practice";
  // Where the text is read from: everyone's memory, or its practice. Nowhere while it names a
  // client and has no practice to be private to.
  const keep = privacy.clean || practiceId !== null;
  return db.$transaction(async (tx) => {
    try {
      const id = randomUUID();
      let derivationId: string | null = null;
      if (keep) {
        derivationId = randomUUID();
        const derivationPractice = lessonScope === "practice" ? practiceId : null;
        await tx.$executeRaw`INSERT INTO koala_memory_derivations
            (id, "spaceId", "practiceId", "botId", "userId", kind, content)
          VALUES (${derivationId}, ${scope.spaceId}, ${derivationPractice}, ${input.botId ?? null},
            ${scope.userId}, 'lesson',
            ${await koalaText(tx, "koala_memory_derivations", derivationId, scope.spaceId).seal("content", text)})`;
        if (input.from?.length)
          await linkKoalaMemory(
            tx,
            scope,
            derivationPractice,
            { kind: "derivation", id: derivationId },
            { derivesFrom: input.from },
          );
      }
      await tx.$executeRaw`INSERT INTO koala_lessons
          (id, "spaceId", "practiceId", "derivationId", "checkId", "botId", "proposedByUserId", content,
           "contentSha256", origin, scope, status, privacy, "privacyReasons")
        VALUES (${id}, ${scope.spaceId}, ${practiceId}, ${derivationId}, ${input.checkId ?? null},
          ${input.botId ?? null}, ${scope.userId},
          ${await koalaText(tx, "koala_lessons", id, scope.spaceId).seal("content", text)},
          ${sha(text)}, ${input.origin}, ${lessonScope}, 'proposed',
          ${privacy.clean ? "clean" : "client_data"}, ${privacy.reasons}::text[])`;
      return (await readLessons(tx, scope, [id]))[0]!;
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

/** «Correggi e ricorda»: the rule a person wrote on a check, proposed as a lesson. */
export async function proposeKoalaLessonFromCheck(
  db: Db,
  scope: KoalaPracticeScope,
  checkId: string,
): Promise<KoalaLessonView> {
  const [check] = await db.$queryRaw<
    Array<{ id: string; spaceId: string; botId: string; expectedRule: string }>
  >`SELECT id, "spaceId", "botId", "expectedRule" FROM koala_checks
    WHERE id = ${checkId} AND "spaceId" = ${scope.spaceId}`;
  if (!check) throw new KoalaPracticeError("NOT_FOUND", "Controllo non trovato");
  const rule = await koalaText(db, "koala_checks", check.id, check.spaceId).open(
    "expectedRule",
    check.expectedRule,
  );
  return proposeKoalaLesson(db, scope, {
    text: rule,
    origin: "person",
    checkId: check.id,
    botId: check.botId,
  });
}

export function getKoalaLesson(db: Db, scope: KoalaPracticeScope, lessonId: string) {
  return readLessons(db, scope, [lessonId]).then((rows) => {
    if (!rows[0]) throw new KoalaPracticeError("NOT_FOUND", "Lezione non trovata");
    return rows[0];
  });
}

export function listKoalaLessons(db: Db, scope: KoalaPracticeScope): Promise<KoalaLessonView[]> {
  return readLessons(db, scope);
}

/** What the check and the exam found, while the lesson is still proposed. */
export async function recordKoalaLessonChecks(
  db: Db,
  scope: KoalaPracticeScope,
  lessonId: string,
  input: {
    privacy?: KoalaLessonPrivacy;
    exam?: { passed: boolean; reason: string; numbers: Record<string, unknown> };
  },
): Promise<void> {
  try {
    await db.$executeRaw`UPDATE koala_lessons SET
        privacy = COALESCE(${input.privacy ? (input.privacy.clean ? "clean" : "client_data") : null}, privacy),
        "privacyReasons" = COALESCE(${input.privacy?.reasons ?? null}::text[], "privacyReasons"),
        "examPassed" = COALESCE(${input.exam?.passed ?? null}::boolean, "examPassed"),
        exam = COALESCE(${input.exam ? JSON.stringify(input.exam.numbers) : null}::jsonb, exam),
        "examReason" = COALESCE(${input.exam?.reason ?? null}, "examReason"),
        "examAt" = CASE WHEN ${input.exam ? 1 : 0} = 1 THEN CURRENT_TIMESTAMP ELSE "examAt" END
      WHERE id = ${lessonId} AND "spaceId" = ${scope.spaceId} AND status = 'proposed'`;
  } catch (error) {
    refused(error);
  }
}

/** The authorized person's confirmation, by name: the lesson becomes active. */
export function activateKoalaLesson(
  db: Db,
  scope: KoalaPracticeScope,
  lessonId: string,
  channel: KoalaApprovalChannel,
): Promise<KoalaLessonView> {
  return db.$transaction(async (tx) => {
    try {
      const [lesson] = await readLessons(tx, scope, [lessonId]);
      if (!lesson) throw new KoalaPracticeError("NOT_FOUND", "Lezione non trovata");
      const approval = await recordKoalaApproval(tx, {
        spaceId: scope.spaceId,
        subjectKind: "lesson",
        subjectId: lesson.id,
        subjectVersion: lesson.contentSha256,
        practiceId: lesson.scope === "practice" ? lesson.practiceId : null,
        decision: "approved",
        channel,
      });
      await tx.$executeRaw`UPDATE koala_lessons SET status = 'active', "approvalId" = ${approval.id}
        WHERE id = ${lesson.id}`;
      await tx.$executeRaw`UPDATE koala_approvals SET state = 'used', "usedAt" = CURRENT_TIMESTAMP
        WHERE id = ${approval.id}`;
      return (await readLessons(tx, scope, [lesson.id]))[0]!;
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

export async function rejectKoalaLesson(
  db: Db,
  scope: KoalaPracticeScope,
  lessonId: string,
): Promise<void> {
  try {
    await db.$executeRaw`UPDATE koala_lessons SET status = 'rejected'
      WHERE id = ${lessonId} AND "spaceId" = ${scope.spaceId} AND status = 'proposed'`;
  } catch (error) {
    refused(error);
  }
}

/** A revocation goes through the derivation table: the lesson and all it gave leave every answer. */
export async function revokeKoalaLesson(
  db: Db,
  scope: KoalaPracticeScope,
  lessonId: string,
  reason = "",
) {
  const lesson = await getKoalaLesson(db, scope, lessonId);
  if (!lesson.derivationId) {
    await rejectKoalaLesson(db, scope, lessonId);
    return [];
  }
  return revokeKoalaMemory(db, scope, { kind: "derivation", id: lesson.derivationId, reason });
}

/** The lessons an answer follows: those active for everyone, and those of its practice. */
export async function koalaActiveLessons(
  db: Db,
  scope: KoalaPracticeScope,
  practiceId: string | null,
): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string; spaceId: string; content: string }>>`
    SELECT d.id, d."spaceId", d.content FROM koala_lessons l
      JOIN koala_memory_derivations d ON d.id = l."derivationId" AND d."revokedAt" IS NULL
    WHERE l."spaceId" = ${scope.spaceId} AND l.status = 'active'
      AND (l.scope = 'common' OR l."practiceId" IS NOT DISTINCT FROM ${practiceId})
    ORDER BY l."activatedAt", l.id`;
  return Promise.all(
    rows.map((row) =>
      koalaText(db, "koala_memory_derivations", row.id, row.spaceId).open("content", row.content),
    ),
  );
}
