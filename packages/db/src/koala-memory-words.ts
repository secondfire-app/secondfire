import { koalaItalianTermSet, koalaItalianWords } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { CIPHERTEXT_PREFIX } from "./encryption/content-crypto.js";
import { contentEncryptionOf } from "./encryption/content-encryption.js";
import { koalaMemorySearchTokens } from "./encryption/koala-search-tokens.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, memoria fase 3 blocco A: the searchable words of practice memory.
 * Plaintext rows need nothing here: PostgreSQL reads them with the Italian dictionary.
 * A row sealed with the company key gets, in the same transaction, its blind index: the keyed
 * HMACs of its Italian roots (`koala_memory_search_terms`), made with the space's search key.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaMemorySearchKind = "fact" | "passage" | "episode";
export type KoalaMemoryWords = { kind: KoalaMemorySearchKind; id: string; text: string };

/** The text a row is searched by, the same at writing, indexing and scoring. */
export const koalaFactSearchText = (fact: {
  subject: string;
  statement: string;
  value: string | null;
}) => `${fact.subject.replace(/[._-]/g, " ")} ${fact.statement} ${fact.value ?? ""}`;
export const koalaEpisodeSearchText = (episode: { title: string; summary: string }) =>
  `${episode.title} ${episode.summary}`;

/** Writes the blind index of rows just sealed. Does nothing while new writes stay in plaintext. */
export async function koalaIndexMemoryWords(
  tx: Tx,
  spaceId: string,
  practiceId: string | null,
  rows: readonly KoalaMemoryWords[],
): Promise<void> {
  const ring = contentEncryptionOf(tx)?.ring;
  if (!ring?.encryptWrites || practiceId === null || !rows.length) return;
  const key = await ring.current(spaceId);
  for (let start = 0; start < rows.length; start += 400) {
    const values = rows.slice(start, start + 400).map(
      (row) =>
        Sql.sql`(${row.kind}, ${row.id}, ${spaceId}, ${practiceId}, ${key.id},
            ${koalaMemorySearchTokens(key, koalaItalianTermSet(row.text))}::int[])`,
    );
    await tx.$executeRaw`INSERT INTO koala_memory_search_terms
        (kind, "itemId", "spaceId", "practiceId", "keyId", tokens)
      VALUES ${Sql.join(values)} ON CONFLICT (kind, "itemId") DO NOTHING`;
  }
}

/** Words of a query, without accents removed: PostgreSQL's dictionary reduces them itself. */
const queryWords = (query: string) =>
  [
    ...new Set(
      query
        .normalize("NFKC")
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? [],
    ),
  ].filter((word) => koalaItalianTermSet(word).length > 0);

/**
 * The SQL condition «this row matches one of the words», for the row aliased `alias` with
 * searchable text `text`. A row with a blind index matches through it; a row without one is
 * plaintext and matches through PostgreSQL text search. Null when the query has no words.
 */
export async function koalaMemoryMatch(
  db: Tx,
  spaceId: string,
  kind: KoalaMemorySearchKind,
  itemId: Sql.Sql,
  text: Sql.Sql,
  query: string,
): Promise<Sql.Sql | null> {
  const words = queryWords(query);
  const terms = koalaItalianTermSet(koalaItalianWords(query).join(" "));
  if (!words.length || !terms.length) return null;
  const keys = (await contentEncryptionOf(db)?.ring.allFresh(spaceId)) ?? [];
  const blind = keys.map(
    (key) =>
      Sql.sql`(t."keyId" = ${key.id} AND t.tokens && ${koalaMemorySearchTokens(key, terms)}::int[])`,
  );
  const indexed = Sql.sql`SELECT 1 FROM koala_memory_search_terms t WHERE t.kind = ${kind} AND t."itemId" = ${itemId}`;
  const plaintext = Sql.sql`(NOT EXISTS (${indexed})
    AND to_tsvector('italian'::regconfig, ${text}) @@ to_tsquery('italian'::regconfig, ${words.join(" | ")}))`;
  return blind.length
    ? Sql.sql`(EXISTS (${indexed} AND (${Sql.join(blind, " OR ")})) OR ${plaintext})`
    : plaintext;
}

export type KoalaMemoryIndexProgress = {
  table: string;
  /** Sealed rows that had no searchable words. */
  missing: number;
  indexed: number;
  /** Rows whose key this installation cannot open: left as they are, counted, retried next run. */
  unreadable: number;
};

type SealedRow = { id: string; spaceId: string; practiceId: string; a: string; b: string | null };
const INDEX_SPECS: ReadonlyArray<{
  kind: KoalaMemorySearchKind;
  table: "koala_source_passages" | "koala_memory_facts" | "koala_memory_episodes";
  select: Sql.Sql;
  sealed: Sql.Sql;
  text: (
    row: SealedRow,
    open: (column: string, value: string | null) => Promise<string | null>,
  ) => Promise<string>;
}> = [
  {
    kind: "passage",
    table: "koala_source_passages",
    select: Sql.sql`SELECT r.id, r."spaceId", r."practiceId", r.text AS a, NULL::text AS b FROM koala_source_passages r`,
    sealed: Sql.sql`r.text LIKE ${`${CIPHERTEXT_PREFIX}%`}`,
    text: async (row, open) => (await open("text", row.a)) ?? "",
  },
  {
    kind: "fact",
    table: "koala_memory_facts",
    select: Sql.sql`SELECT r.id, r."spaceId", r."practiceId", r.statement AS a, r.value AS b, r.subject FROM koala_memory_facts r`,
    sealed: Sql.sql`r."practiceId" IS NOT NULL AND r.status NOT IN ('revoked', 'rejected')
      AND (r.statement LIKE ${`${CIPHERTEXT_PREFIX}%`} OR r.value LIKE ${`${CIPHERTEXT_PREFIX}%`})`,
    text: async (row, open) =>
      koalaFactSearchText({
        subject: (row as SealedRow & { subject: string }).subject,
        statement: (await open("statement", row.a)) ?? "",
        value: await open("value", row.b),
      }),
  },
  {
    kind: "episode",
    table: "koala_memory_episodes",
    select: Sql.sql`SELECT r.id, r."spaceId", r."practiceId", r.title AS a, r.summary AS b FROM koala_memory_episodes r`,
    sealed: Sql.sql`r."revokedAt" IS NULL
      AND (r.title LIKE ${`${CIPHERTEXT_PREFIX}%`} OR r.summary LIKE ${`${CIPHERTEXT_PREFIX}%`})`,
    text: async (row, open) =>
      koalaEpisodeSearchText({
        title: (await open("title", row.a)) ?? "",
        summary: (await open("summary", row.b)) ?? "",
      }),
  },
];

/**
 * Maintenance, memoria fase 3: gives searchable words to practice memory sealed before this
 * phase. Reads sealed rows without words, decrypts them in memory, writes only new rows of
 * `koala_memory_search_terms`; no existing row changes. Run as the system, across spaces.
 * Interrupted, it continues from the rows still without words. `dryRun` only counts.
 */
export async function indexKoalaMemoryWords(
  db: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  options: { dryRun?: boolean; batchSize?: number; signal?: AbortSignal; spaceId?: string } = {},
): Promise<KoalaMemoryIndexProgress[]> {
  const ring = contentEncryptionOf(db)?.ring;
  if (!ring) throw new Error("Indexing sealed memory needs an encrypting database client");
  const take = options.batchSize ?? 200;
  const results: KoalaMemoryIndexProgress[] = [];
  for (const spec of INDEX_SPECS) {
    const progress = { table: spec.table, missing: 0, indexed: 0, unreadable: 0 };
    const space = options.spaceId ? Sql.sql`AND r."spaceId" = ${options.spaceId}` : Sql.empty;
    const missing = Sql.sql`${spec.sealed} ${space} AND NOT EXISTS (SELECT 1 FROM koala_memory_search_terms t
      WHERE t.kind = ${spec.kind} AND t."itemId" = r.id)`;
    let cursor = "";
    for (;;) {
      options.signal?.throwIfAborted();
      const rows = await db.$queryRaw<SealedRow[]>`${spec.select}
        WHERE ${missing} AND r.id > ${cursor} ORDER BY r.id LIMIT ${take}`;
      if (!rows.length) break;
      cursor = rows.at(-1)!.id;
      progress.missing += rows.length;
      if (options.dryRun) continue;
      for (const row of rows) {
        const fields = koalaText(db, spec.table, row.id, row.spaceId);
        let text: string;
        try {
          text = await spec.text(row, (column, value) => fields.open(column, value));
        } catch {
          progress.unreadable++;
          continue;
        }
        const key = await ring.current(row.spaceId);
        progress.indexed += await db.$executeRaw`INSERT INTO koala_memory_search_terms
            (kind, "itemId", "spaceId", "practiceId", "keyId", tokens)
          VALUES (${spec.kind}, ${row.id}, ${row.spaceId}, ${row.practiceId}, ${key.id},
            ${koalaMemorySearchTokens(key, koalaItalianTermSet(text))}::int[])
          ON CONFLICT (kind, "itemId") DO NOTHING`;
      }
    }
    results.push(progress);
  }
  return results;
}
