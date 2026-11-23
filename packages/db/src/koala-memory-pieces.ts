import { randomUUID } from "node:crypto";
import type { KoalaMemoryDeposit } from "@rakazo/core";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). The index of the memory: one row per piece
 * of text of every deposit, with its fingerprint (koala_memory_pieces). Text and fingerprint
 * are sealed like the content they come from; the row is seen by who sees the source, and goes
 * with it.
 *
 * Writing is the system's (the index sweep). Reading has two ways, both needed by a search:
 * - `koalaMemoryIndexPieces` reads a whole space as the system, to build the in-memory index;
 * - `koalaVisibleMemoryPieceIds` asks the database, as the person, which rows they may see.
 *   A search keeps only those: the barriers of the database decide, not the app.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

/** Where a piece comes from. Exactly the references its deposit needs are set. */
export type KoalaMemoryPieceSource = {
  deposit: KoalaMemoryDeposit;
  /** The place: «message:<id>», «sheet:<path>», «note:<document>:<line>», «fact:<id>»… */
  sourceKey: string;
  sourceVersion?: string;
  threadId?: string | null;
  messageId?: string | null;
  seq?: number | null;
  botId?: string | null;
  documentId?: string | null;
  line?: number | null;
  practiceId?: string | null;
  factId?: string | null;
  episodeId?: string | null;
  passageId?: string | null;
  path?: string | null;
  folder?: string | null;
  /** The moment of the source: when it was said, written or learned. */
  createdAt: Date;
};
export type KoalaMemoryPieceInput = KoalaMemoryPieceSource & {
  /** The pieces of the place's text, in order. */
  texts: readonly string[];
  /** What the place is called where it has a name of its own (a sheet's title). */
  title?: string | null;
  /** Who said it, where the source says so in its own words (a sheet's «Detto da»). */
  author?: string | null;
  /** The person who wrote a chat message. An agent's message names the agent in `botId`. */
  authorUserId?: string | null;
};
export type KoalaMemoryPieceRow = Required<Omit<KoalaMemoryPieceSource, "sourceVersion">> & {
  id: string;
  spaceId: string;
  piece: number;
  sourceVersion: string;
  text: string;
  title: string | null;
  author: string | null;
  authorUserId: string | null;
  /** Base64 of 32-bit floats, or null until the model has read the piece. */
  fingerprint: string | null;
  model: string | null;
  indexedAt: Date;
};

type StoredRow = Omit<KoalaMemoryPieceRow, "text" | "title" | "author" | "authorUserId"> & {
  content: string;
};

const COLUMNS = Sql.raw(`p.id, p."spaceId", p.deposit, p."sourceKey", p.piece, p."sourceVersion",
  p."threadId", p."messageId", p.seq, p."botId", p."documentId", p.line, p."practiceId",
  p."factId", p."episodeId", p."passageId", p.path, p.folder, p.content, p.fingerprint, p.model,
  p."createdAt", p."indexedAt"`);

async function open(db: unknown, row: StoredRow): Promise<KoalaMemoryPieceRow> {
  const text = koalaText(db, "koala_memory_pieces", row.id, row.spaceId);
  const { content, ...rest } = row;
  const parsed = JSON.parse(await text.open("content", content)) as {
    t: string;
    n?: string;
    w?: string;
    u?: string;
  };
  return {
    ...rest,
    text: parsed.t,
    title: parsed.n ?? null,
    author: parsed.w ?? null,
    authorUserId: parsed.u ?? null,
    fingerprint: row.fingerprint ? await text.open("fingerprint", row.fingerprint) : null,
  };
}

/** How big the index of a space is and when it last changed: cheap, read before every search. */
export type KoalaMemoryIndexSignature = {
  pieces: number;
  fingerprints: number;
  latest: Date | null;
};
export function koalaMemoryIndexSignature(
  db: Tx,
  spaceId: string,
): Promise<KoalaMemoryIndexSignature> {
  return runAsSystem("koala memory index: size and last change of a space", async () => {
    const [row] = await db.$queryRaw<
      Array<{ pieces: number; fingerprints: number; latest: Date | null }>
    >`SELECT count(*)::int AS pieces, count(fingerprint)::int AS fingerprints,
        max("indexedAt") AS latest FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}`;
    return row ?? { pieces: 0, fingerprints: 0, latest: null };
  });
}

/** Counts per deposit, for the preview of the index command and the report: never contents. */
export function koalaMemoryIndexCounts(db: Tx, spaceId: string) {
  return runAsSystem(
    "koala memory index: counts per deposit",
    () =>
      db.$queryRaw<
        Array<{ deposit: KoalaMemoryDeposit; places: number; pieces: number; fingerprints: number }>
      >`SELECT deposit, count(DISTINCT "sourceKey")::int AS places, count(*)::int AS pieces,
        count(fingerprint)::int AS fingerprints
      FROM koala_memory_pieces WHERE "spaceId" = ${spaceId} GROUP BY deposit ORDER BY deposit`,
  );
}

/** Every piece of a space, opened: the system's read that builds the in-memory index. */
export function koalaMemoryIndexPieces(db: Tx, spaceId: string): Promise<KoalaMemoryPieceRow[]> {
  return runAsSystem("koala memory index: load a space's pieces to search them", async () => {
    const rows = await db.$queryRaw<StoredRow[]>`SELECT ${COLUMNS} FROM koala_memory_pieces p
      WHERE p."spaceId" = ${spaceId} ORDER BY p."sourceKey", p.piece`;
    return Promise.all(rows.map((row) => open(db, row)));
  });
}

/** The places of a deposit that are indexed, with the version of the source they were read at. */
export function koalaMemoryIndexedPlaces(db: Tx, spaceId: string, deposit: KoalaMemoryDeposit) {
  return runAsSystem(
    "koala memory index: which places are indexed",
    () =>
      db.$queryRaw<Array<{ sourceKey: string; sourceVersion: string }>>`
      SELECT DISTINCT "sourceKey", "sourceVersion" FROM koala_memory_pieces
      WHERE "spaceId" = ${spaceId} AND deposit = ${deposit}`,
  );
}

async function insertPlace(tx: Tx, spaceId: string, place: KoalaMemoryPieceInput) {
  let inserted = 0;
  for (const [piece, text] of place.texts.entries()) {
    const id = randomUUID();
    const content = await koalaText(tx, "koala_memory_pieces", id, spaceId).seal(
      "content",
      JSON.stringify({
        t: text,
        ...(place.title ? { n: place.title } : {}),
        ...(place.author ? { w: place.author } : {}),
        ...(place.authorUserId ? { u: place.authorUserId } : {}),
      }),
    );
    inserted +=
      await tx.$executeRaw`INSERT INTO koala_memory_pieces (id, "spaceId", deposit, "sourceKey", piece,
        "sourceVersion", "threadId", "messageId", seq, "botId", "documentId", line, "practiceId",
        "factId", "episodeId", "passageId", path, folder, content, "createdAt")
      VALUES (${id}, ${spaceId}, ${place.deposit}, ${place.sourceKey}, ${piece},
        ${place.sourceVersion ?? ""}, ${place.threadId ?? null}, ${place.messageId ?? null},
        ${place.seq ?? null}, ${place.botId ?? null}, ${place.documentId ?? null},
        ${place.line ?? null}, ${place.practiceId ?? null}, ${place.factId ?? null},
        ${place.episodeId ?? null}, ${place.passageId ?? null}, ${place.path ?? null},
        ${place.folder ?? null}, ${content}, ${place.createdAt})
      ON CONFLICT ("spaceId", "sourceKey", piece) DO NOTHING`;
  }
  return inserted;
}

/**
 * Writes places and says how many were new. With `replace` the pieces a place had are replaced
 * by the ones given, in one transaction; without, a place already there is left as it is. A
 * second run never leaves doubles.
 */
export function koalaWriteMemoryPlaces(
  db: Db,
  spaceId: string,
  places: readonly KoalaMemoryPieceInput[],
  options: { replace?: boolean } = {},
): Promise<number> {
  if (!places.length) return Promise.resolve(0);
  return runAsSystem("koala memory index: write the pieces of changed sources", () =>
    db.$transaction(async (tx) => {
      if (options.replace)
        await tx.$executeRaw`DELETE FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}
          AND "sourceKey" IN (${Sql.join(places.map((place) => place.sourceKey))})`;
      let written = 0;
      for (const place of places) if (await insertPlace(tx, spaceId, place)) written++;
      return written;
    }),
  );
}

/** Removes places whose source is gone (a deleted sheet, a note line, revoked practice memory). */
export function koalaDeleteMemoryPlaces(
  db: Tx,
  spaceId: string,
  sourceKeys: readonly string[],
): Promise<number> {
  if (!sourceKeys.length) return Promise.resolve(0);
  return runAsSystem("koala memory index: forget the pieces of deleted sources", async () => {
    let removed = 0;
    for (let start = 0; start < sourceKeys.length; start += 500)
      removed += await db.$executeRaw`DELETE FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}
        AND "sourceKey" IN (${Sql.join(sourceKeys.slice(start, start + 500))})`;
    return removed;
  });
}

/** Pieces the model has not read yet (or read with another model), oldest first. */
export function koalaPendingMemoryPieces(
  db: Tx,
  spaceId: string,
  model: string,
  limit: number,
): Promise<Array<{ id: string; text: string }>> {
  return runAsSystem("koala memory index: pieces waiting for their fingerprint", async () => {
    const rows = await db.$queryRaw<StoredRow[]>`SELECT ${COLUMNS} FROM koala_memory_pieces p
      WHERE p."spaceId" = ${spaceId} AND (p.fingerprint IS NULL OR p.model <> ${model})
      ORDER BY p."indexedAt", p.id LIMIT ${limit}`;
    return Promise.all(rows.map(async (row) => ({ id: row.id, text: (await open(db, row)).text })));
  });
}

/** Stores fingerprints, sealed like the text they were read from. */
export function koalaStoreMemoryFingerprints(
  db: Tx,
  spaceId: string,
  model: string,
  fingerprints: ReadonlyArray<{ id: string; fingerprint: string }>,
): Promise<void> {
  return runAsSystem("koala memory index: store fingerprints", async () => {
    for (const row of fingerprints) {
      const sealed = await koalaText(db, "koala_memory_pieces", row.id, spaceId).seal(
        "fingerprint",
        row.fingerprint,
      );
      await db.$executeRaw`UPDATE koala_memory_pieces SET fingerprint = ${sealed}, model = ${model},
        "indexedAt" = clock_timestamp() WHERE id = ${row.id} AND "spaceId" = ${spaceId}`;
    }
  });
}

/** Forgets the fingerprints of a space (not the texts): the next sweep computes them again. */
export function koalaForgetMemoryFingerprints(db: Tx, spaceId: string): Promise<number> {
  return runAsSystem(
    "koala memory index: forget fingerprints to compute them again",
    () =>
      db.$executeRaw`UPDATE koala_memory_pieces SET fingerprint = NULL, model = NULL,
      "indexedAt" = clock_timestamp() WHERE "spaceId" = ${spaceId} AND fingerprint IS NOT NULL`,
  );
}

/** Chats of a space with messages the sweep has not read yet, and the last one it read. */
export function koalaMemoryChatsToIndex(
  db: Tx,
  spaceId: string,
  limit: number,
): Promise<Array<{ threadId: string; lastSeq: number }>> {
  return runAsSystem(
    "koala memory index: chats with messages still to read",
    () =>
      db.$queryRaw<Array<{ threadId: string; lastSeq: number }>>`
      SELECT t.id AS "threadId", COALESCE(s."lastSeq", -1) AS "lastSeq"
      FROM threads t LEFT JOIN koala_memory_index_chats s ON s."chatThreadId" = t.id
      WHERE t."spaceId" = ${spaceId} AND t."helperBotId" IS NULL
        AND EXISTS (SELECT 1 FROM messages m
          WHERE m."threadId" = t.id AND m.seq > COALESCE(s."lastSeq", -1))
      ORDER BY t.id LIMIT ${limit}`,
  );
}

/**
 * Moves a chat's sweep from the message it started at to the last one it read. If the mark
 * moved in the meantime (a changed message sent it back), nothing is written and the next
 * pass starts from where the mark is now.
 */
export function koalaSetMemoryChatSeq(
  db: Tx,
  spaceId: string,
  threadId: string,
  from: number,
  to: number,
): Promise<boolean> {
  return runAsSystem("koala memory index: move a chat's sweep forward", async () => {
    const moved =
      await db.$executeRaw`INSERT INTO koala_memory_index_chats ("chatThreadId", "spaceId", "lastSeq")
      VALUES (${threadId}, ${spaceId}, ${to})
      ON CONFLICT ("chatThreadId") DO UPDATE SET "lastSeq" = EXCLUDED."lastSeq",
        "updatedAt" = clock_timestamp()
      WHERE koala_memory_index_chats."lastSeq" = ${from}`;
    return moved > 0;
  });
}

/** Starts a space's index again from nothing: every piece and the cursor. Sources are untouched. */
export function koalaResetMemoryIndex(db: Db, spaceId: string): Promise<number> {
  return runAsSystem("koala memory index: rebuild a space's index from its sources", () =>
    db.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM koala_memory_index_chats WHERE "spaceId" = ${spaceId}`;
      return tx.$executeRaw`DELETE FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}`;
    }),
  );
}

/**
 * What the caller may read, asked to the database in the caller's own context (run it inside
 * `runAsTenant`), as sets: the chats with the moment each is read from, the note documents, the
 * practices whose memory is readable, the sheet folders. The same functions and row-level
 * security that guard the sources answer. A search orders only pieces inside these sets.
 */
export type KoalaMemoryVisibility = {
  /** Chat → ISO moment it is read from; «-infinity» when the whole chat is. Absent: not readable. */
  chats: Record<string, string>;
  documents: Set<string>;
  practices: Set<string>;
  folders: Set<string>;
};
export async function koalaMemoryVisibility(
  db: Tx,
  spaceId: string,
  folders: readonly string[],
): Promise<KoalaMemoryVisibility> {
  const [row] = await db.$queryRaw<
    Array<{
      chats: Record<string, string> | null;
      documents: string[];
      practices: string[];
      folders: string[];
    }>
  >`SELECT (SELECT koala_chats_read_windows()) AS chats,
      ARRAY(SELECT d.id FROM memory_documents d WHERE d."spaceId" = ${spaceId}) AS documents,
      ARRAY(SELECT p.id FROM koala_practices p WHERE p."spaceId" = ${spaceId}
        AND koala_memory_readable(p."spaceId", p.id)) AS practices,
      ARRAY(SELECT f FROM unnest(${[...folders]}::text[]) AS f WHERE koala_can_see_memory_folder(
        ${spaceId}, f, NULLIF(current_setting('app.user_id', true), ''))) AS folders`;
  return {
    chats: row?.chats ?? {},
    documents: new Set(row?.documents ?? []),
    practices: new Set(row?.practices ?? []),
    folders: new Set(row?.folders ?? []),
  };
}

/**
 * The last word is the database's: of these pieces, the ones the caller may see (run it inside
 * `runAsTenant`). Row-level security checks each row against its own source: the message, the
 * document, the fact, the folder. A search returns a place only if all its pieces are here.
 */
export async function koalaVisibleMemoryPieceIds(
  db: Tx,
  spaceId: string,
  ids?: readonly string[],
): Promise<Set<string>> {
  if (ids && !ids.length) return new Set();
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}
      ${ids ? Sql.sql`AND id = ANY(${[...ids]}::text[])` : Sql.empty}`;
  return new Set(rows.map((row) => row.id));
}
