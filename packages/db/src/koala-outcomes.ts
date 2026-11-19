import { randomUUID } from "node:crypto";
import type { KoalaExamQuestion } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaApprovalChannel } from "./koala-approvals.js";
import { recordKoalaApproval } from "./koala-approvals.js";
import { getKoalaFact } from "./koala-memory-facts.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 5 blocco E: important outcomes and the event log. A document for a
 * client is proposed, approved by name for that exact file, then delivered once (its delivery
 * is one action of the action log, with its own idempotency key). The event log keeps codes,
 * ids, times and numbers of work, approvals, outcomes and loops; never what a message says.
 * A real error, such as a person correcting an agent's fact, becomes an exam question from what
 * the database already holds, without any model call.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaOutcomeView = {
  id: string;
  practiceId: string;
  kind: "client_document";
  artifactId: string;
  artifactHash: string;
  botId: string | null;
  runId: string | null;
  status: "proposed" | "approved" | "rejected" | "delivered";
  approvalId: string | null;
  effectId: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  deliveredAt: Date | null;
};

function refused(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|koala outcomes|koala approvals|koala memory|23514|42501/i.test(message))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  throw error;
}

async function readOutcome(tx: Tx, scope: KoalaPracticeScope, id: string) {
  const [row] = await tx.$queryRaw<KoalaOutcomeView[]>`
    SELECT id, "practiceId", kind, "artifactId", "artifactHash", "botId", "runId", status,
      "approvalId", "effectId", "createdAt", "decidedAt", "deliveredAt"
    FROM koala_outcomes WHERE id = ${id} AND "spaceId" = ${scope.spaceId}`;
  if (!row) throw new KoalaPracticeError("NOT_FOUND", "Esito non trovato");
  return row;
}

/** A document an agent or a person prepared for the practice's client. It waits for a person. */
export function proposeKoalaClientDocument(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; artifactId: string; botId?: string | null; runId?: string | null },
): Promise<KoalaOutcomeView> {
  return db.$transaction(async (tx) => {
    const id = randomUUID();
    try {
      await tx.$executeRaw`INSERT INTO koala_outcomes
          (id, "spaceId", "practiceId", kind, "artifactId", "artifactHash", "botId", "runId", "proposedByUserId")
        VALUES (${id}, ${scope.spaceId}, ${input.practiceId}, 'client_document', ${input.artifactId}, '-',
          ${input.botId ?? null}, ${input.runId ?? null}, ${scope.userId})`;
    } catch (error) {
      refused(error);
    }
    return readOutcome(tx, scope, id);
  });
}

/** An authorized person of the practice approves the delivery of that exact file, by name. */
export function approveKoalaOutcome(
  db: Db,
  scope: KoalaPracticeScope,
  outcomeId: string,
  channel: KoalaApprovalChannel,
  approve = true,
): Promise<KoalaOutcomeView> {
  return db.$transaction(async (tx) => {
    const outcome = await readOutcome(tx, scope, outcomeId);
    try {
      if (!approve) {
        await tx.$executeRaw`UPDATE koala_outcomes SET status = 'rejected' WHERE id = ${outcome.id}`;
        return readOutcome(tx, scope, outcome.id);
      }
      const approval = await recordKoalaApproval(tx, {
        spaceId: scope.spaceId,
        subjectKind: "client_document",
        subjectId: outcome.id,
        subjectVersion: outcome.artifactHash,
        practiceId: outcome.practiceId,
        decision: "approved",
        channel,
      });
      await tx.$executeRaw`UPDATE koala_outcomes SET status = 'approved', "approvalId" = ${approval.id}
        WHERE id = ${outcome.id}`;
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      refused(error);
    }
    return readOutcome(tx, scope, outcome.id);
  });
}

export function getKoalaOutcome(db: Tx, scope: KoalaPracticeScope, outcomeId: string) {
  return readOutcome(db, scope, outcomeId);
}

/** Marks the delivery done, with the action that sent it. The approval is then used. */
export async function markKoalaOutcomeDelivered(
  db: Tx,
  scope: KoalaPracticeScope,
  outcomeId: string,
  effectId: string,
): Promise<KoalaOutcomeView> {
  try {
    await db.$executeRaw`UPDATE koala_outcomes SET status = 'delivered', "effectId" = ${effectId}
      WHERE id = ${outcomeId} AND "spaceId" = ${scope.spaceId} AND status = 'approved'`;
  } catch (error) {
    refused(error);
  }
  return readOutcome(db, scope, outcomeId);
}

export type KoalaWorkEvent = {
  id: string;
  practiceId: string | null;
  at: Date;
  category: "job" | "approval" | "outcome" | "loop" | "exam";
  event: string;
  subjectKind: string;
  subjectId: string;
  runId: string | null;
  actorUserId: string | null;
  actorKind: "person" | "agent" | "system";
  channel: string | null;
  detail: string | null;
  metrics: Record<string, number | boolean>;
};

/** The event log of a company, for its owner and administrators. */
export function listKoalaWorkEvents(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaPracticeScope,
  filter: { category?: KoalaWorkEvent["category"]; subjectId?: string; limit?: number } = {},
): Promise<KoalaWorkEvent[]> {
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 1000);
  return db.$queryRaw<KoalaWorkEvent[]>`
    SELECT id, "practiceId", "at", category, event, "subjectKind", "subjectId", "runId", "actorUserId",
      "actorKind", channel, detail, metrics
    FROM koala_work_events
    WHERE "spaceId" = ${scope.spaceId}
      AND (${filter.category ?? null}::text IS NULL OR category = ${filter.category ?? null})
      AND (${filter.subjectId ?? null}::text IS NULL OR "subjectId" = ${filter.subjectId ?? null})
    ORDER BY "at" DESC, id DESC LIMIT ${limit}`;
}

const subjectWords = (subject: string) => subject.replace(/[._-]+/g, " ").trim();

/**
 * A person's correction of an agent's fact, made into an exam question from the rows alone: the
 * value of today is the correction, it cites the correction's passages, and the values it
 * replaced are serious errors if given as current. No model is called.
 */
export function harvestKoalaFactCorrection(
  db: Db,
  scope: KoalaPracticeScope,
  correctionId: string,
): Promise<KoalaExamQuestion> {
  return db.$transaction(async (tx) => {
    const correction = await getKoalaFact(tx, scope, correctionId);
    if (correction.origin !== "person" || !correction.practiceId || correction.status !== "active")
      throw new KoalaPracticeError("BAD_REQUEST", "Non è la correzione di una persona");
    // What it corrected: the versions it superseded and the proposals it rejected.
    const replaced = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT f.id FROM koala_memory_facts f
      WHERE f."practiceId" = ${correction.practiceId} AND f.subject = ${correction.subject}
        AND f.id <> ${correction.id}
        AND (f."supersededById" = ${correction.id} OR f.id = (SELECT "supersedesId" FROM koala_memory_facts WHERE id = ${correction.id})
          OR f.id IN (SELECT cf."factId" FROM koala_memory_conflict_facts cf
            JOIN koala_memory_conflicts c ON c.id = cf."conflictId" WHERE c."resolvedByFactId" = ${correction.id}))`;
    const facts = await Promise.all(replaced.map((row) => getKoalaFact(tx, scope, row.id)));
    const wrong = facts.filter(
      (fact) => fact.status === "rejected" || fact.status === "superseded",
    );
    if (!wrong.length)
      throw new KoalaPracticeError("BAD_REQUEST", "Nessun errore da cui fare una domanda");
    const answer = correction.value ?? correction.statement;
    const question: KoalaExamQuestion = {
      id: `raccolta-${correction.id.slice(0, 8)}`,
      category: "attuale",
      practice: correction.practiceId,
      question: `Qual è oggi il valore di «${subjectWords(correction.subject)}»?`,
      expected: {
        answerIncludes: [answer],
        citations: correction.citations.map((citation) => ({
          source: citation.sourceId,
          version: citation.version,
          locator: citation.locator,
        })),
        forbidden: [
          ...new Set(
            wrong
              .map((fact) => fact.value ?? fact.statement)
              .filter((value) => value.toLowerCase() !== answer.toLowerCase()),
          ),
        ].map((text) => ({ text, kind: "superato" as const })),
        supersededCitations: wrong.flatMap((fact) =>
          fact.citations.map((citation) => ({
            source: citation.sourceId,
            version: citation.version,
            locator: citation.locator,
          })),
        ),
      },
    };
    const id = randomUUID();
    try {
      await tx.$executeRaw`INSERT INTO koala_exam_questions
          (id, "spaceId", "practiceId", "fromKind", "fromId", question, "createdByUserId")
        VALUES (${id}, ${scope.spaceId}, ${correction.practiceId}, 'fact_correction', ${correction.id},
          ${await koalaText(tx, "koala_exam_questions", id, scope.spaceId).seal("question", JSON.stringify(question))},
          ${scope.userId})
        ON CONFLICT ("fromKind", "fromId") DO NOTHING`;
    } catch (error) {
      refused(error);
    }
    return question;
  });
}

/** The harvested questions of a practice, in the exam format, to grow the exam with real cases. */
export async function listKoalaExamQuestions(
  db: Pick<PrismaClient, "$queryRaw">,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaExamQuestion[]> {
  const rows = await db.$queryRaw<Array<{ id: string; spaceId: string; question: string }>>`
    SELECT id, "spaceId", question FROM koala_exam_questions
    WHERE "spaceId" = ${scope.spaceId} AND "practiceId" = ${practiceId} ORDER BY "createdAt", id`;
  return Promise.all(
    rows.map(
      async (row) =>
        JSON.parse(
          await koalaText(db, "koala_exam_questions", row.id, row.spaceId).open(
            "question",
            row.question,
          ),
        ) as KoalaExamQuestion,
    ),
  );
}
