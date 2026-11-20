import type { KoalaDataLevel } from "@rakazo/contracts";
import type {
  KoalaCitation,
  KoalaFactView,
  KoalaSearchExclusion,
  KoalaSearchHit,
  PrismaClient,
} from "@rakazo/db";
import {
  getKoalaFact,
  KoalaPracticeError,
  koalaPracticeDataLevel,
  koalaSearchHitKey,
  koalaSourceVersionsDataLevel,
  listKoalaConflicts,
} from "@rakazo/db";
import * as z from "zod";
import type { KoalaMeaningSearch } from "./koala-memory-meaning.js";
import { koalaSearchPractice } from "./koala-memory-meaning.js";
import type { KoalaModelGateway } from "./koala-model-gateway.js";
import type { KoalaPracticeModel } from "./koala-practice-agent.js";

/**
 * Koala fork, memoria fase 3 blocco C: the whole search chain of a practice.
 * 1-3. Filter by permission and practice, search by words (and, if ever approved, by meaning).
 * 4.   Rereading: a model reads the best results and picks the passages (optional).
 * 5.   Validity and conflicts: only what is valid now (or then) stays; every open conflict on
 *      what was found is reported with both sides and their sources, by code, never left to a model.
 * 6.   Evidence pack: the citations to reopen (passage of that version), what was left out and why.
 * Every model call goes through Koala Gateway. The space's own memory is not part of the chain.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaRetrievalActor = { spaceId: string; userId: string; botId?: string };

export type KoalaRetrievalDeps = {
  prisma: Db;
  gateway: KoalaModelGateway;
  /** The model that rereads and answers. Without it, no rereading and no model answer. */
  model?: KoalaPracticeModel;
  meaning?: KoalaMeaningSearch | null;
  /**
   * Koala fork, chat di pratica: one purpose for every call of the chain (the Gateway records
   * it), instead of the rereading's and the answer's own.
   */
  purpose?: string;
  /** Prepared for the «regole dello spazio» layer; never called while the layer is off. */
  spaceRules?: (actor: KoalaRetrievalActor) => Promise<Array<{ path: string; text: string }>>;
};

/** The space's rules (MEMORY.md and the other documents) stay out of a practice's chain. */
export const KOALA_SPACE_RULES_LAYER = {
  enabled: false,
  reason: "spento: la memoria dello spazio non entra nella catena della pratica",
} as const;

export const KOALA_RETRIEVAL_LIMITS = { reread: 12, kept: 8, chosen: 6 } as const;
export const KOALA_REREAD_PURPOSE = "rilettura della memoria";
export const KOALA_EVIDENCE_ANSWER_PURPOSE = "risposta sulla pratica con prove";

export type KoalaEvidenceCitation = {
  passageId: string;
  sourceId: string;
  sourceTitle: string;
  versionId: string;
  version: number;
  documentDate: string | null;
  locator: string;
  textSha256: string;
  text: string;
};
export type KoalaEvidenceFact = {
  factId: string;
  subject: string;
  statement: string;
  value: string | null;
  version: number;
  status: KoalaFactView["status"];
  validFrom: string | null;
  validTo: string | null;
  learnedAt: string;
  activatedAt: string | null;
  conflictId: string | null;
  citations: KoalaEvidenceCitation[];
};
export type KoalaEvidenceEpisode = {
  episodeId: string;
  kind: string;
  title: string;
  summary: string;
  occurredAt: string;
  citations: KoalaEvidenceCitation[];
};
export type KoalaEvidenceConflict = {
  conflictId: string;
  subject: string;
  /** Both sides (or all of them), each with the passages it rests on. */
  facts: KoalaEvidenceFact[];
  /** Sides this context may not read (another agent's work): counted, never shown. */
  hiddenSides: number;
};
export type KoalaEvidencePack = {
  practiceId: string;
  question: string;
  knownAt: string | null;
  mode: "parole" | "doppia";
  reread: boolean;
  facts: KoalaEvidenceFact[];
  passages: KoalaEvidenceCitation[];
  episodes: KoalaEvidenceEpisode[];
  conflicts: KoalaEvidenceConflict[];
  /** Every passage to reopen, once: the ones found and the ones the facts rest on. */
  citations: KoalaEvidenceCitation[];
  excluded: KoalaSearchExclusion[];
  spaceRules: typeof KOALA_SPACE_RULES_LAYER;
  trajectory: {
    searched: true;
    candidates: number;
    hits: number;
    /** Results given to the rereading model, and how many it kept. */
    rereadOffered: number;
    chosen: number;
    modelCalls: number;
    ms: number;
  };
  /** Raw model replies, for the logs: a failed question is reread without new calls. */
  trace: { reread?: { prompt: string; reply: string } };
};

const cite = (citation: KoalaCitation): KoalaEvidenceCitation => ({
  passageId: citation.passageId,
  sourceId: citation.sourceId,
  sourceTitle: citation.sourceTitle,
  versionId: citation.versionId,
  version: citation.version,
  documentDate: citation.documentDate,
  locator: citation.locator,
  textSha256: citation.textSha256,
  text: citation.text,
});
const iso = (date: Date | null) => date?.toISOString() ?? null;
const evidenceFact = (fact: KoalaFactView): KoalaEvidenceFact => ({
  factId: fact.id,
  subject: fact.subject,
  statement: fact.statement,
  value: fact.value,
  version: fact.version,
  status: fact.status,
  validFrom: iso(fact.validFrom),
  validTo: iso(fact.validTo),
  learnedAt: fact.learnedAt.toISOString(),
  activatedAt: iso(fact.activatedAt),
  conflictId: fact.openConflictId,
  citations: fact.citations.map(cite),
});

function json<T>(schema: z.ZodType<T>, text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function ask(
  deps: KoalaRetrievalDeps,
  actor: KoalaRetrievalActor,
  purpose: string,
  prompt: { system: string; user: string },
  /** Koala fork, livelli: the highest level among the sources this call sends. */
  dataLevel: KoalaDataLevel,
) {
  const model = deps.model!;
  return deps.gateway.call(
    {
      userId: actor.userId,
      spaceId: actor.spaceId,
      botId: actor.botId,
      provider: model.provider,
      model: model.model,
      method: model.method,
      endpoint: model.endpoint,
      purpose: deps.purpose ?? purpose,
      dataLevel,
    },
    () => model.complete(prompt, { dataLevel }),
  );
}

export const KOALA_REREAD_SYSTEM = [
  "Rileggi i risultati di una ricerca nella memoria di una pratica e scegli quelli che servono a rispondere.",
  "Ogni risultato ha un riferimento ref. Non inventare riferimenti. Se nessuno serve, rispondi con un elenco vuoto.",
  'Rispondi solo con JSON: {"chosen": [ref, ...]} in ordine di importanza.',
].join(" ");
const Reread = z.object({ chosen: z.array(z.string()).max(50) });

const hitView = (hit: KoalaSearchHit, ref: string) =>
  hit.kind === "fact"
    ? {
        ref,
        kind: "fatto",
        subject: hit.fact.subject,
        text: hit.fact.statement,
        value: hit.fact.value,
      }
    : hit.kind === "passage"
      ? {
          ref,
          kind: "passaggio",
          source: hit.passage.sourceTitle,
          version: hit.passage.version,
          locator: hit.passage.locator,
          text: hit.passage.text,
        }
      : { ref, kind: "episodio", text: `${hit.episode.title}. ${hit.episode.summary}` };

/** Passi 1-6, without the final answer: the evidence a person or a model answers from. */
export async function koalaPracticeEvidence(
  deps: KoalaRetrievalDeps,
  actor: KoalaRetrievalActor,
  input: {
    practiceId: string;
    question: string;
    knownAt?: Date;
    reread?: boolean;
    /**
     * Koala fork, chat di pratica: leave out what an agent produced (facts, episodes, sides of
     * a conflict), so that the answer rests only on what every person of the chat may read,
     * the invited consultant included (the agent barrier, scelta A of 19/11).
     */
    withoutAgentWork?: boolean;
  },
): Promise<KoalaEvidencePack> {
  const started = performance.now();
  const question = input.question.replace(/\s+/g, " ").trim().slice(0, 2_000);
  if (!question) throw new KoalaPracticeError("BAD_REQUEST", "Domanda vuota");
  const found = await koalaSearchPractice(deps, actor, {
    practiceId: input.practiceId,
    query: question,
    knownAt: input.knownAt,
  });
  const agentWork = (hit: KoalaSearchHit) =>
    Boolean(input.withoutAgentWork) &&
    ((hit.kind === "fact" && Boolean(hit.fact.botId)) ||
      (hit.kind === "episode" && Boolean(hit.episode.botId)));
  const search = {
    ...found,
    hits: found.hits.filter((hit) => !agentWork(hit)),
    keyword: found.keyword.filter((hit) => !agentWork(hit)),
  };
  let modelCalls = search.modelCalls;
  const excluded = [...search.excluded];
  for (const hit of found.hits)
    if (agentWork(hit))
      excluded.push({
        kind: hit.kind,
        id: hit.id,
        label: label(hit),
        reason: "prodotto da un agente: fuori dalla chat di pratica",
      });
  const trace: KoalaEvidencePack["trace"] = {};

  // 4. Rereading: the model sees the best results only, never what the search excluded.
  let kept: KoalaSearchHit[];
  let offered = 0;
  if (input.reread && deps.model && search.hits.length) {
    const top = search.hits.slice(0, KOALA_RETRIEVAL_LIMITS.reread);
    offered = top.length;
    const refs = new Map(top.map((hit, index) => [`r${index + 1}`, hit]));
    const user = JSON.stringify({
      task: "reread",
      question,
      knownAt: input.knownAt?.toISOString() ?? null,
      results: [...refs].map(([ref, hit]) => hitView(hit, ref)),
    });
    // The best results may come from any source of the practice: the call takes their highest.
    const reply = await ask(
      deps,
      actor,
      KOALA_REREAD_PURPOSE,
      { system: KOALA_REREAD_SYSTEM, user },
      await koalaPracticeDataLevel(deps.prisma, actor.spaceId, input.practiceId),
    );
    modelCalls++;
    trace.reread = { prompt: user, reply };
    const chosen = [...new Set(json(Reread, reply)?.chosen ?? [])]
      .map((ref) => refs.get(ref))
      .filter((hit): hit is KoalaSearchHit => Boolean(hit))
      .slice(0, KOALA_RETRIEVAL_LIMITS.chosen);
    const picked = new Set(chosen.map(koalaSearchHitKey));
    for (const hit of top)
      if (!picked.has(koalaSearchHitKey(hit)))
        excluded.push({
          kind: hit.kind,
          id: hit.id,
          label: label(hit),
          reason: "non scelto dalla rilettura",
        });
    kept = chosen;
  } else {
    kept = search.hits.slice(0, KOALA_RETRIEVAL_LIMITS.kept);
    for (const hit of search.hits.slice(KOALA_RETRIEVAL_LIMITS.kept))
      excluded.push({
        kind: hit.kind,
        id: hit.id,
        label: label(hit),
        reason: "oltre i primi risultati",
      });
  }

  // 5. Validity and conflicts. The search already kept only valid rows; a fact in an open
  // conflict brings in every side of it, with its sources, whether or not it was found.
  const facts = kept.flatMap((hit) => (hit.kind === "fact" ? [hit.fact] : []));
  // A conflict concerns the question when one of its facts was kept by the rereading, or when
  // it scores at least half the best fact by words: a shared word like «contratto» is not
  // enough. Fused ranks are not used here: their scores are all close to each other.
  const factHits = search.keyword.flatMap((hit) => (hit.kind === "fact" ? [hit] : []));
  const bestFact = Math.max(0, ...factHits.map((hit) => hit.score));
  const concerned = [
    ...(input.reread && deps.model ? facts : []),
    ...factHits.filter((hit) => hit.score >= bestFact / 2).map((hit) => hit.fact),
  ];
  const conflictIds = new Set(
    concerned.flatMap((fact) => (fact.openConflictId ? [fact.openConflictId] : [])),
  );
  const conflicts: KoalaEvidenceConflict[] = [];
  if (!input.knownAt && conflictIds.size) {
    for (const conflict of await listKoalaConflicts(deps.prisma, actor, {
      practiceId: input.practiceId,
    })) {
      if (!conflictIds.has(conflict.id)) continue;
      const sides: KoalaEvidenceFact[] = [];
      let hiddenSides = 0;
      for (const factId of conflict.factIds) {
        const fact = await getKoalaFact(deps.prisma, actor, factId).catch((error: unknown) => {
          if (error instanceof KoalaPracticeError) return null;
          throw error;
        });
        if (!fact || (input.withoutAgentWork && fact.botId)) hiddenSides++;
        else if (fact.status !== "revoked" && fact.status !== "rejected")
          sides.push(evidenceFact(fact));
      }
      conflicts.push({
        conflictId: conflict.id,
        subject: conflict.subject,
        facts: sides,
        hiddenSides,
      });
    }
  }

  // 6. Evidence pack.
  const passages = kept.flatMap((hit) => (hit.kind === "passage" ? [cite(hit.passage)] : []));
  const episodes = kept.flatMap((hit) =>
    hit.kind === "episode"
      ? [
          {
            episodeId: hit.episode.id,
            kind: hit.episode.kind,
            title: hit.episode.title,
            summary: hit.episode.summary,
            occurredAt: hit.episode.occurredAt.toISOString(),
            citations: hit.episode.citations.map(cite),
          },
        ]
      : [],
  );
  const evidenceFacts = facts.map(evidenceFact);
  const citations = new Map<string, KoalaEvidenceCitation>();
  for (const citation of [
    ...evidenceFacts.flatMap((fact) => fact.citations),
    ...passages,
    ...episodes.flatMap((episode) => episode.citations),
    ...conflicts.flatMap((conflict) => conflict.facts.flatMap((fact) => fact.citations)),
  ])
    citations.set(citation.passageId, citation);
  return {
    practiceId: input.practiceId,
    question,
    knownAt: input.knownAt?.toISOString() ?? null,
    mode: search.mode,
    reread: Boolean(input.reread && deps.model),
    facts: evidenceFacts,
    passages,
    episodes,
    conflicts,
    citations: [...citations.values()],
    excluded,
    spaceRules: KOALA_SPACE_RULES_LAYER,
    trajectory: {
      searched: true,
      candidates: search.candidates,
      hits: search.hits.length,
      rereadOffered: offered,
      chosen: kept.length,
      modelCalls,
      ms: Math.round(performance.now() - started),
    },
    trace,
  };
}

function label(hit: KoalaSearchHit) {
  if (hit.kind === "fact") return `fatto ${hit.fact.subject} v${hit.fact.version}`;
  if (hit.kind === "passage")
    return `${hit.passage.sourceTitle} v${hit.passage.version}, ${hit.passage.locator}`;
  return `episodio ${hit.episode.title}`;
}

export const KOALA_EVIDENCE_ANSWER_SYSTEM = [
  "Rispondi alla domanda sulla pratica usando solo le prove date: fatti, passaggi, episodi.",
  "Cita i passaggi con il loro passageId. Se le prove non bastano, rispondi che non lo sai.",
  'Rispondi solo con JSON: {"answer": string, "citations": [passageId]}.',
].join(" ");
const Answer = z.object({
  answer: z.string().min(1).max(4_000),
  citations: z.array(z.string()).max(20),
});

/** The note every answer carries for each open conflict: both sides and their sources. */
export function koalaConflictNote(conflict: KoalaEvidenceConflict): string {
  const sides = conflict.facts.map((fact) => {
    const sources = fact.citations
      .map((c) => `${c.sourceTitle} v${c.version}, ${c.locator}`)
      .join("; ");
    return `«${fact.value ?? fact.statement}» (${sources || "senza fonte"})`;
  });
  const hidden = conflict.hiddenSides ? ` e ${conflict.hiddenSides} versione non visibile qui` : "";
  return `Attenzione: conflitto aperto su ${conflict.subject}: ${sides.join(" contro ")}${hidden}. Serve la decisione di una persona.`;
}

export const KOALA_NO_EVIDENCE_ANSWER =
  "Non lo so: la memoria di questa pratica non contiene prove per rispondere.";

export type KoalaEvidenceAnswer = {
  answer: string;
  /** Only passages of the pack: a citation the model invents is dropped and counted. */
  citations: KoalaEvidenceCitation[];
  droppedCitations: number;
  modelCalls: number;
  trace: { prompt: string; reply: string } | null;
};

/**
 * The answer from the evidence. Without evidence, «non lo so» without asking any model. Every
 * open conflict is written into the answer by code, with both sources: it is never silent.
 */
export async function koalaAnswerFromEvidence(
  deps: KoalaRetrievalDeps,
  actor: KoalaRetrievalActor,
  pack: KoalaEvidencePack,
  /** Koala fork, memoria fase 5: the confirmed lessons the answer follows (koalaActiveLessons). */
  options: { lessons?: readonly string[] } = {},
): Promise<KoalaEvidenceAnswer> {
  const notes = pack.conflicts.map(koalaConflictNote);
  const empty = !pack.facts.length && !pack.passages.length && !pack.episodes.length;
  if (empty && !notes.length)
    return {
      answer: KOALA_NO_EVIDENCE_ANSWER,
      citations: [],
      droppedCitations: 0,
      modelCalls: 0,
      trace: null,
    };
  if (!deps.model) throw new KoalaPracticeError("BAD_REQUEST", "Nessun modello per rispondere");
  const user = JSON.stringify({
    task: "answer",
    question: pack.question,
    knownAt: pack.knownAt,
    facts: pack.facts.map(({ citations, ...fact }) => ({
      ...fact,
      citations: citations.map((c) => c.passageId),
    })),
    passages: pack.passages,
    episodes: pack.episodes,
    conflicts: pack.conflicts.map((conflict) => ({
      subject: conflict.subject,
      values: conflict.facts.map((fact) => fact.value ?? fact.statement),
    })),
    citable: pack.citations,
    ...(options.lessons?.length ? { lessons: options.lessons } : {}),
  });
  const reply = await ask(
    deps,
    actor,
    KOALA_EVIDENCE_ANSWER_PURPOSE,
    { system: KOALA_EVIDENCE_ANSWER_SYSTEM, user },
    await koalaSourceVersionsDataLevel(
      deps.prisma,
      actor.spaceId,
      pack.citations.map((citation) => citation.versionId),
    ),
  );
  const parsed = json(Answer, reply);
  const offered = new Map(pack.citations.map((citation) => [citation.passageId, citation]));
  const asked = [...new Set(parsed?.citations ?? [])];
  const citations = asked
    .map((id) => offered.get(id))
    .filter((citation): citation is KoalaEvidenceCitation => Boolean(citation));
  // Both sides of a conflict are cited, whatever the model chose.
  for (const conflict of pack.conflicts)
    for (const fact of conflict.facts)
      for (const citation of fact.citations)
        if (!citations.some((c) => c.passageId === citation.passageId)) citations.push(citation);
  const answer = [parsed?.answer ?? KOALA_NO_EVIDENCE_ANSWER, ...notes].join("\n\n");
  return {
    answer,
    citations,
    droppedCitations: asked.length - citations.filter((c) => asked.includes(c.passageId)).length,
    modelCalls: 1,
    trace: { prompt: user, reply },
  };
}
