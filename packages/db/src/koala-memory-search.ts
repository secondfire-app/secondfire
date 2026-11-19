import { koalaKeywordScores } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import type { KoalaEpisodeView } from "./koala-memory-episodes.js";
import { koalaPracticeEpisodesWhere } from "./koala-memory-episodes.js";
import type { KoalaFactView } from "./koala-memory-facts.js";
import { koalaPracticeFactsWhere } from "./koala-memory-facts.js";
import type { KoalaMemorySearchKind } from "./koala-memory-words.js";
import {
  koalaEpisodeSearchText,
  koalaFactSearchText,
  koalaMemoryMatch,
} from "./koala-memory-words.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { getKoalaPractice, KoalaPracticeError } from "./koala-practices.js";
import type { KoalaCitation } from "./koala-sources.js";
import { koalaPracticeCitationsWhere, koalaPracticeSourceVersions } from "./koala-sources.js";

/**
 * Koala fork, memoria fase 3, passi 1 e 2 della catena: search a practice by its words.
 * 1. The server checks the practice and runs every query in the caller's own context, so the
 *    database barriers of fase 2 (practice, client, agent, chat, background work) decide what
 *    is found. Nothing is filtered after the search.
 * 2. Facts, passages of the sources and episodes are found by their words; a row matched but
 *    not valid now (superseded fact, older version, pending fact) is listed as excluded, with
 *    the reason. With `knownAt` the chain answers «cosa sapevamo il <data>?» instead.
 * Revoked memory and rejected facts are never matched. The space's own memory is not searched.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaSearchHit =
  | { kind: "fact"; id: string; score: number; text: string; fact: KoalaFactView }
  | { kind: "passage"; id: string; score: number; text: string; passage: KoalaCitation }
  | { kind: "episode"; id: string; score: number; text: string; episode: KoalaEpisodeView };
export type KoalaSearchExclusion = {
  kind: KoalaMemorySearchKind;
  id: string;
  /** What it is, without its content: «fatto contratto.durata v1», «Contratto v1, pagina 1». */
  label: string;
  reason: string;
};
export type KoalaSearchResult = {
  hits: KoalaSearchHit[];
  excluded: KoalaSearchExclusion[];
  /** Rows the words matched, before the validity check and the score. */
  candidates: number;
};
export type KoalaSearchInput = {
  practiceId: string;
  query: string;
  /** «Cosa sapevamo il <data>?»: memory as Koala knew it at that moment. */
  knownAt?: Date;
  /** The moment of the world the answer is about; default now. */
  at?: Date;
  limit?: number;
};

type KoalaSearchMoment = Pick<KoalaSearchInput, "knownAt" | "at">;

export const KOALA_SEARCH_LIMITS = { candidates: 200, hits: 20 } as const;
const BOOST: Record<KoalaMemorySearchKind, number> = { fact: 1.5, passage: 1, episode: 0.8 };
const day = (date: Date) => date.toISOString().slice(0, 10);

const FACT_TEXT = Sql.raw(
  `translate(f.subject, '._-', '   ') || ' ' || f.statement || ' ' || COALESCE(f.value, '')`,
);

const factLabel = (fact: KoalaFactView) => `fatto ${fact.subject} v${fact.version}`;
const passageLabel = (passage: KoalaCitation) =>
  `${passage.sourceTitle} v${passage.version}, ${passage.locator}`;

/** Why a matched fact does not answer for now (or for `knownAt`); null when it does. */
function factExcluded(fact: KoalaFactView, input: KoalaSearchMoment): string | null {
  if (input.knownAt) {
    const known = input.knownAt;
    if (!fact.activatedAt || fact.activatedAt > known) return `non ancora noto il ${day(known)}`;
    if (fact.supersededAt && fact.supersededAt <= known) return `già superato il ${day(known)}`;
    return null;
  }
  const at = input.at ?? new Date();
  if (fact.status === "superseded") return "superato da una versione più nuova";
  if (fact.status !== "active")
    return fact.openConflictId ? null : "in attesa di conferma di una persona";
  if (fact.validFrom && fact.validFrom > at) return `in vigore solo dal ${day(fact.validFrom)}`;
  if (fact.validTo && fact.validTo <= at) return `non più in vigore dal ${day(fact.validTo)}`;
  return null;
}

function passageClassifier(
  versions: Awaited<ReturnType<typeof koalaPracticeSourceVersions>>,
  input: KoalaSearchMoment,
) {
  const latest = new Map<string, number>();
  for (const version of versions)
    if (!input.knownAt || version.receivedAt <= input.knownAt)
      latest.set(version.sourceId, Math.max(latest.get(version.sourceId) ?? 0, version.version));
  const arrival = new Map(versions.map((version) => [version.versionId, version.receivedAt]));
  return (passage: KoalaCitation): string | null => {
    if (input.knownAt && (arrival.get(passage.versionId) ?? passage.receivedAt) > input.knownAt)
      return `arrivata dopo il ${day(input.knownAt)}`;
    const newest = latest.get(passage.sourceId);
    if (newest !== undefined && passage.version < newest)
      return `versione superata dalla v${newest}`;
    return null;
  };
}

type Matches = { fact: Sql.Sql; passage: Sql.Sql; episode: Sql.Sql };

/** The rows a condition finds in the practice, split into valid ones and excluded ones. */
async function gather(
  db: Tx,
  scope: KoalaPracticeScope,
  input: Omit<KoalaSearchInput, "query">,
  match: Matches,
  limit: number,
) {
  const facts = await koalaPracticeFactsWhere(
    db,
    scope,
    input.practiceId,
    Sql.sql`f.status IN ('active', 'superseded', 'proposed', 'confirmed') AND ${match.fact}`,
    limit,
  );
  const passages = await koalaPracticeCitationsWhere(
    db,
    scope,
    input.practiceId,
    match.passage,
    limit,
  );
  const episodes = await koalaPracticeEpisodesWhere(
    db,
    scope,
    input.practiceId,
    input.knownAt ? Sql.sql`${match.episode} AND e."learnedAt" <= ${input.knownAt}` : match.episode,
  );
  const passageExcluded = passageClassifier(
    await koalaPracticeSourceVersions(db, scope, input.practiceId),
    input,
  );
  const excluded: KoalaSearchExclusion[] = [];
  const kept: KoalaSearchHit[] = [];
  for (const fact of facts) {
    const reason = factExcluded(fact, input);
    if (reason) excluded.push({ kind: "fact", id: fact.id, label: factLabel(fact), reason });
    else kept.push({ kind: "fact", id: fact.id, score: 0, text: koalaFactSearchText(fact), fact });
  }
  for (const passage of passages) {
    const reason = passageExcluded(passage);
    if (reason)
      excluded.push({
        kind: "passage",
        id: passage.passageId,
        label: passageLabel(passage),
        reason,
      });
    else
      kept.push({ kind: "passage", id: passage.passageId, score: 0, text: passage.text, passage });
  }
  for (const episode of episodes.slice(0, limit))
    kept.push({
      kind: "episode",
      id: episode.id,
      score: 0,
      text: koalaEpisodeSearchText(episode),
      episode,
    });
  return { kept, excluded, candidates: facts.length + passages.length + episodes.length };
}

async function readablePractice(db: Tx, scope: KoalaPracticeScope, practiceId: string) {
  if (!(await getKoalaPractice(db, scope, practiceId)))
    throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
}

/** The key that names a hit across kinds, as the rank lists use it: «fact:<id>». */
export const koalaSearchHitKey = (hit: Pick<KoalaSearchHit, "kind" | "id">) =>
  `${hit.kind}:${hit.id}`;

/** Passi 1 e 2: the practice's memory that matches the words, valid now (or then), scored. */
export async function searchKoalaPracticeMemory(
  db: Tx,
  scope: KoalaPracticeScope,
  input: KoalaSearchInput,
): Promise<KoalaSearchResult> {
  await readablePractice(db, scope, input.practiceId);
  const query = input.query.slice(0, 2_000);
  const [fact, passage, episode] = await Promise.all([
    koalaMemoryMatch(db, scope.spaceId, "fact", Sql.raw("f.id"), FACT_TEXT, query),
    koalaMemoryMatch(db, scope.spaceId, "passage", Sql.raw("p.id"), Sql.raw("p.text"), query),
    koalaMemoryMatch(
      db,
      scope.spaceId,
      "episode",
      Sql.raw("e.id"),
      Sql.raw("e.title || ' ' || e.summary"),
      query,
    ),
  ]);
  if (!fact || !passage || !episode) return { hits: [], excluded: [], candidates: 0 };
  const { kept, excluded, candidates } = await gather(
    db,
    scope,
    input,
    { fact, passage, episode },
    KOALA_SEARCH_LIMITS.candidates,
  );
  const byKey = new Map(kept.map((hit) => [koalaSearchHitKey(hit), hit]));
  // A blind-index collision matches no word once decrypted: it scores 0 and is left out here.
  const scores = koalaKeywordScores(
    query,
    kept.map((hit) => ({ id: koalaSearchHitKey(hit), text: hit.text, boost: BOOST[hit.kind] })),
  );
  const hits = scores
    .slice(0, Math.min(input.limit ?? KOALA_SEARCH_LIMITS.hits, 100))
    .map(({ id, score }) => ({ ...byKey.get(id)!, score }) as KoalaSearchHit);
  return { hits, excluded, candidates };
}

export const KOALA_MEANING_ITEM_LIMIT = 500;

/**
 * Memoria fase 3 blocco B: every valid row of the practice (now, or as known at `knownAt`), for
 * a search by meaning, which has no words to match. The same checks as the search by words:
 * the database barriers decide what is read, revoked memory never comes back.
 */
export async function koalaPracticeMemoryItems(
  db: Tx,
  scope: KoalaPracticeScope,
  input: Omit<KoalaSearchInput, "query">,
): Promise<KoalaSearchHit[]> {
  await readablePractice(db, scope, input.practiceId);
  const all = Sql.sql`TRUE`;
  const { kept } = await gather(
    db,
    scope,
    input,
    { fact: all, passage: all, episode: all },
    KOALA_MEANING_ITEM_LIMIT,
  );
  return kept;
}
