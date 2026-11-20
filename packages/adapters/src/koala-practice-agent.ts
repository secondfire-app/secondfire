import type { KoalaDataLevel } from "@rakazo/contracts";
import type { KoalaCitation, KoalaFactView, KoalaPracticeScope, PrismaClient } from "@rakazo/db";
import {
  addKoalaDerivation,
  getKoalaPractice,
  KoalaPracticeError,
  koalaCurrentFacts,
  koalaFactsKnownAt,
  koalaSourceVersionsDataLevel,
  listKoalaConflicts,
  listKoalaPracticePassages,
  proposeKoalaFact,
  recordKoalaEpisode,
} from "@rakazo/db";
import * as z from "zod";
import type { KoalaModelGateway } from "./koala-model-gateway.js";
import type { ModelProviderConnectionType } from "./model-provider-policy.js";

/**
 * Koala fork, memoria fase 2: what an agent does with the memory of a practice. It compares two
 * versions of a source and answers questions, always with citations. Every model call goes
 * through Koala Gateway; the database decides what the caller may read. Proposals wait for a
 * person: the agent never confirms.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;

/** The model the agent asks: a plain send, wrapped here by the gateway. */
export type KoalaPracticeModel = {
  provider: string;
  model: string;
  method: ModelProviderConnectionType;
  endpoint?: string;
  /** Koala fork, chat di pratica: `dataLevel`, the level of what this call sends. */
  complete(
    prompt: { system: string; user: string },
    options?: { dataLevel?: KoalaDataLevel },
  ): Promise<string>;
};
export type KoalaPracticeAgentDeps = {
  prisma: Db;
  gateway: KoalaModelGateway;
  model: KoalaPracticeModel;
};
export type KoalaPracticeActor = KoalaPracticeScope & { botId?: string };

export class KoalaPracticeAgentError extends Error {}

const passageView = (citation: KoalaCitation) => ({
  passageId: citation.passageId,
  version: citation.version,
  documentDate: citation.documentDate,
  locator: citation.locator,
  text: citation.text,
});

async function ask(
  deps: KoalaPracticeAgentDeps,
  actor: KoalaPracticeActor,
  purpose: string,
  prompt: { system: string; user: string },
  /** Koala fork, livelli: the source versions whose passages this call sends. */
  versionIds: readonly string[],
) {
  return deps.gateway.call(
    {
      userId: actor.userId,
      spaceId: actor.spaceId,
      botId: actor.botId,
      provider: deps.model.provider,
      model: deps.model.model,
      method: deps.model.method,
      endpoint: deps.model.endpoint,
      purpose,
      dataLevel: await koalaSourceVersionsDataLevel(deps.prisma, actor.spaceId, versionIds),
    },
    () => deps.model.complete(prompt),
  );
}

function json<T>(schema: z.ZodType<T>, text: string): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start)
    throw new KoalaPracticeAgentError("Risposta del modello non valida");
  const parsed = schema.safeParse(JSON.parse(text.slice(start, end + 1)));
  if (!parsed.success) throw new KoalaPracticeAgentError("Risposta del modello non valida");
  return parsed.data;
}

const Difference = z.object({
  subject: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,199}$/),
  statement: z.string().min(1).max(2000),
  before: z.object({ value: z.string().max(500), passageId: z.string() }).nullable(),
  after: z.object({ value: z.string().min(1).max(500), passageId: z.string() }),
});
const Comparison = z.object({
  summary: z.string().min(1).max(4000),
  differences: z.array(Difference).max(50),
});

export const KOALA_COMPARE_SYSTEM = [
  "Confronti due versioni dello stesso documento di una pratica.",
  "Usa solo i passaggi dati, citali con il loro passageId, non inventare citazioni.",
  'Rispondi solo con JSON: {"summary": string, "differences": [{"subject": string, "statement": string,',
  '"before": {"value": string, "passageId": string} | null, "after": {"value": string, "passageId": string}}]}.',
].join(" ");

/**
 * Compares two versions of a source. Each difference becomes a proposed fact citing the newer
 * passage; where a fact on the subject is already in force, both are kept in an open conflict.
 * A citation the model invents, or one from the wrong version, discards that difference.
 */
export async function koalaCompareSourceVersions(
  deps: KoalaPracticeAgentDeps,
  actor: KoalaPracticeActor,
  input: { practiceId: string; sourceId: string; fromVersion: number; toVersion: number },
) {
  const practice = await getKoalaPractice(deps.prisma, actor, input.practiceId);
  if (!practice) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
  const passages = await listKoalaPracticePassages(deps.prisma, actor, input.practiceId, {
    sourceId: input.sourceId,
  });
  const before = passages.filter((p) => p.version === input.fromVersion);
  const after = passages.filter((p) => p.version === input.toVersion);
  if (!before.length || !after.length)
    throw new KoalaPracticeError("NOT_FOUND", "Versioni non leggibili");
  const reply = await ask(
    deps,
    actor,
    "confronto delle fonti",
    {
      system: KOALA_COMPARE_SYSTEM,
      user: JSON.stringify({
        task: "compare",
        source: after[0]!.sourceTitle,
        before: before.map(passageView),
        after: after.map(passageView),
      }),
    },
    [...before, ...after].map((passage) => passage.versionId),
  );
  const comparison = json(Comparison, reply);
  const ofBefore = new Set(before.map((p) => p.passageId));
  const ofAfter = new Set(after.map((p) => p.passageId));
  const valid = comparison.differences.filter(
    (difference) =>
      ofAfter.has(difference.after.passageId) &&
      (!difference.before || ofBefore.has(difference.before.passageId)),
  );
  const discarded = comparison.differences.length - valid.length;
  const proposals: Array<{ factId: string; conflictId: string | null; subject: string }> = [];
  for (const difference of valid) {
    const [current] = await koalaCurrentFacts(deps.prisma, actor, {
      practiceId: input.practiceId,
      subject: difference.subject,
    });
    const proposed = await proposeKoalaFact(deps.prisma, actor, {
      practiceId: input.practiceId,
      subject: difference.subject,
      statement: difference.statement,
      value: difference.after.value,
      origin: "agent",
      botId: actor.botId ?? null,
      citations: [difference.after.passageId],
      supersedesId: current?.id,
    });
    proposals.push({
      factId: proposed.fact.id,
      conflictId: proposed.conflictId,
      subject: difference.subject,
    });
  }
  const cited = valid.flatMap((d) => [
    d.after.passageId,
    ...(d.before ? [d.before.passageId] : []),
  ]);
  const summary = await addKoalaDerivation(deps.prisma, actor, {
    practiceId: input.practiceId,
    kind: "summary",
    content: comparison.summary,
    botId: actor.botId ?? null,
    citations: [...new Set(cited)],
    from: [
      { kind: "version", id: before[0]!.versionId },
      { kind: "version", id: after[0]!.versionId },
    ],
  });
  const episode = await recordKoalaEpisode(deps.prisma, actor, {
    practiceId: input.practiceId,
    kind: "action",
    title: `Confronto delle versioni ${input.fromVersion} e ${input.toVersion}`,
    summary: `${valid.length} differenze proposte, in attesa di conferma.${discarded ? ` ${discarded} scartate per citazioni non valide.` : ""}`,
    origin: "agent",
    botId: actor.botId ?? null,
    citations: [...new Set(cited)],
    derivesFrom: [{ kind: "derivation", id: summary.id }],
  });
  return { proposals, discarded, summaryId: summary.id, episodeId: episode.id };
}

const Answer = z.object({
  answer: z.string().min(1).max(4000),
  citations: z.array(z.string()).max(20),
});

export const KOALA_ANSWER_SYSTEM = [
  "Rispondi alla domanda sulla pratica usando solo i fatti dati.",
  "Cita i passaggi con il loro passageId. Se i fatti non bastano, dillo. Se un fatto è in conflitto, dillo.",
  'Rispondi solo con JSON: {"answer": string, "citations": [passageId]}.',
].join(" ");

const factView = (fact: KoalaFactView) => ({
  factId: fact.id,
  subject: fact.subject,
  statement: fact.statement,
  value: fact.value,
  validFrom: fact.validFrom?.toISOString() ?? null,
  validTo: fact.validTo?.toISOString() ?? null,
  learnedAt: fact.learnedAt.toISOString(),
  inConflict: Boolean(fact.openConflictId),
  citations: fact.citations.map(passageView),
});

/**
 * Answers a question about a practice from the facts in force (today, or as known at a date).
 * Only those facts and the passages they cite reach the model: a superseded or revoked fact,
 * and the old version it cited, never do. Citations not in the context are dropped.
 */
export async function koalaAnswerPracticeQuestion(
  deps: KoalaPracticeAgentDeps,
  actor: KoalaPracticeActor,
  input: { practiceId: string; question: string; knownAt?: Date },
) {
  const practice = await getKoalaPractice(deps.prisma, actor, input.practiceId);
  if (!practice) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
  const facts = input.knownAt
    ? await koalaFactsKnownAt(deps.prisma, actor, {
        practiceId: input.practiceId,
        knownAt: input.knownAt,
      })
    : await koalaCurrentFacts(deps.prisma, actor, { practiceId: input.practiceId });
  const conflicts = input.knownAt
    ? []
    : await listKoalaConflicts(deps.prisma, actor, { practiceId: input.practiceId });
  const user = JSON.stringify({
    task: "answer",
    question: input.question.slice(0, 2000),
    knownAt: input.knownAt?.toISOString() ?? null,
    facts: facts.map(factView),
    openConflicts: conflicts.map((conflict) => conflict.subject),
  });
  const reply = json(
    Answer,
    await ask(
      deps,
      actor,
      "domanda sulla pratica",
      { system: KOALA_ANSWER_SYSTEM, user },
      facts.flatMap((fact) => fact.citations.map((citation) => citation.versionId)),
    ),
  );
  const offered = new Map(
    facts.flatMap((fact) => fact.citations).map((citation) => [citation.passageId, citation]),
  );
  const citations = [...new Set(reply.citations)]
    .map((id) => offered.get(id))
    .filter((citation): citation is KoalaCitation => Boolean(citation));
  return {
    answer: reply.answer,
    citations,
    droppedCitations: reply.citations.length - citations.length,
    factIds: facts.map((fact) => fact.id),
    /** What the model received, for audit and tests: never more than the facts in force. */
    context: user,
  };
}
