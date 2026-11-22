import { koalaItalianWords } from "@rakazo/core";
import type { MeasureUnit } from "./corpus.js";
import type { MeasureLexicon } from "./search.js";

/**
 * Koala fork, misura della memoria: the words of the store, in a table of the throw-away
 * database, searched with `unaccent` and `pg_trgm` (both are on the test server already).
 * It answers one question: «which known words look like this unknown one?». A typo, a word
 * cut short and a missing accent find their word; a word the store already knows is left alone.
 *
 * The table holds words in plain text. With content encryption on, the product could not keep
 * it as it is: it would need a blind index of trigrams, which nobody has written.
 */
/** What the lexicon needs from a database connection (a `pg` pool has it). */
export type MeasureQueryable = {
  query<Row>(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>;
};

export const MEASURE_LEXICON_SIMILARITY = 0.45;
const SHORTEST = 4;
const PER_WORD = 2;

export async function measureLexicon(
  pool: MeasureQueryable,
  units: readonly MeasureUnit[],
  label: string,
): Promise<MeasureLexicon & { drop(): Promise<void>; words: number }> {
  const table = `koala_misura_parole_${label.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`;
  const known = new Set(units.flatMap((unit) => koalaItalianWords(unit.text)));
  const words = [...known].filter((word) => word.length >= SHORTEST && !/^\d+$/.test(word));
  await pool.query("CREATE EXTENSION IF NOT EXISTS unaccent");
  await pool.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  await pool.query(`DROP TABLE IF EXISTS ${table}`);
  await pool.query(`CREATE TABLE ${table} (word text PRIMARY KEY)`);
  await pool.query(
    `INSERT INTO ${table} (word) SELECT DISTINCT unaccent(w) FROM unnest($1::text[]) AS w ON CONFLICT DO NOTHING`,
    [words],
  );
  await pool.query(`CREATE INDEX ON ${table} USING gin (word gin_trgm_ops)`);
  return {
    words: words.length,
    drop: async () => {
      await pool.query(`DROP TABLE IF EXISTS ${table}`);
    },
    similar: async (asked) => {
      const unknown = [...new Set(asked)].filter(
        (word) => word.length >= SHORTEST && !/^\d+$/.test(word) && !known.has(word),
      );
      const found = new Map<string, string[]>();
      for (const word of unknown) {
        // Words that look alike by trigrams, and words that begin with what was typed.
        const { rows } = await pool.query<{ word: string }>(
          `SELECT word FROM ${table}
           WHERE similarity(word, unaccent($1)) >= $2 OR word LIKE unaccent($1) || '%'
           ORDER BY (word LIKE unaccent($1) || '%') DESC, similarity(word, unaccent($1)) DESC, word
           LIMIT $3`,
          [word, MEASURE_LEXICON_SIMILARITY, PER_WORD],
        );
        if (rows.length)
          found.set(
            word,
            rows.map((row) => row.word),
          );
      }
      return found;
    },
  };
}
