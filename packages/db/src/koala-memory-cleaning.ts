import { randomUUID } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, memoria pulita (23/11/2026): the trace of every cleaning the keeper makes, and the
 * queue of documents that went past their cap. The database decides who reads each cleaning: the
 * one of a memory document is visible exactly when the document is.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw"> | Prisma.TransactionClient;
export type KoalaCleaningScope = { spaceId: string; userId: string };

export type KoalaCleaningRemoved = {
  text: string;
  reason: "duplicate" | "superseded";
  kept: string;
};
export type KoalaCleaningDocumentDetail = {
  removed: KoalaCleaningRemoved[];
  rewritten: Array<{ from: string; to: string[] }>;
};
/** A deleted sheet: its whole text, the sheet that stays and the links moved to it. */
export type KoalaCleaningSheetDetail = {
  original: string;
  content: string;
  links: Array<{
    path: string;
    revisionAfter: string;
    edits: Array<{ start: number; from: string; to: string }>;
  }>;
};

export type KoalaCleaningInput = {
  keeperRunId: string | null;
  bytesBefore: number;
  bytesAfter: number;
  removedCount: number;
  rewrittenCount: number;
  path: string;
  revisionBefore: string;
  revisionAfter: string | null;
} & (
  | { target: "document"; documentId: string; detail: KoalaCleaningDocumentDetail }
  | { target: "sheet"; folder: string; detail: KoalaCleaningSheetDetail }
);

/** Writes the trace, in the same transaction as the cleaning when the caller has one. */
export async function recordKoalaMemoryCleaning(
  db: Db,
  scope: KoalaCleaningScope,
  input: KoalaCleaningInput,
) {
  const id = randomUUID();
  const detail = await koalaText(db, "koala_memory_cleanings", id, scope.spaceId).seal(
    "detail",
    JSON.stringify(input.detail),
  );
  await db.$executeRaw`INSERT INTO koala_memory_cleanings (id, "spaceId", "keeperRunId", target,
      "documentId", path, folder, "revisionBefore", "revisionAfter", "removedCount",
      "rewrittenCount", "bytesBefore", "bytesAfter", detail, "createdByUserId")
    VALUES (${id}, ${scope.spaceId}, ${input.keeperRunId}, ${input.target},
      ${input.target === "document" ? input.documentId : null}, ${input.path},
      ${input.target === "sheet" ? input.folder : null}, ${input.revisionBefore},
      ${input.revisionAfter}, ${input.removedCount}, ${input.rewrittenCount}, ${input.bytesBefore},
      ${input.bytesAfter}, ${detail}, ${scope.userId})`;
  return id;
}

type CleaningRow = {
  id: string;
  spaceId: string;
  target: "document" | "sheet";
  documentId: string | null;
  path: string;
  folder: string | null;
  revisionBefore: string;
  revisionAfter: string | null;
  removedCount: number;
  rewrittenCount: number;
  bytesBefore: number;
  bytesAfter: number;
  detail: string;
  status: "applied" | "undone";
  createdAt: Date;
};
export type KoalaCleaningView = Omit<CleaningRow, "detail" | "spaceId"> & {
  detail: KoalaCleaningDocumentDetail | KoalaCleaningSheetDetail;
};

async function cleaningView(db: Db, row: CleaningRow): Promise<KoalaCleaningView> {
  const { detail, spaceId, ...rest } = row;
  const opened = await koalaText(db, "koala_memory_cleanings", row.id, spaceId).open(
    "detail",
    detail,
  );
  return { ...rest, detail: JSON.parse(opened) as KoalaCleaningView["detail"] };
}

/**
 * The cleanings a person can still bring back: those of the last days, newest first. A row with
 * nothing removed only says «read at this revision»: it is the keeper's, not shown.
 */
export async function listKoalaMemoryCleanings(db: Db, scope: KoalaCleaningScope, days = 30) {
  const rows = await db.$queryRaw<CleaningRow[]>`
    SELECT id, "spaceId", target, "documentId", path, folder, "revisionBefore", "revisionAfter",
      "removedCount", "rewrittenCount", "bytesBefore", "bytesAfter", detail, status, "createdAt"
    FROM koala_memory_cleanings
    WHERE "spaceId" = ${scope.spaceId} AND status = 'applied'
      AND ("removedCount" > 0 OR "rewrittenCount" > 0)
      AND "createdAt" > now() - make_interval(days => ${days})
    ORDER BY "createdAt" DESC, id DESC LIMIT 100`;
  return Promise.all(rows.map((row) => cleaningView(db, row)));
}

export async function getKoalaMemoryCleaning(db: Db, scope: KoalaCleaningScope, id: string) {
  const [row] = await db.$queryRaw<CleaningRow[]>`
    SELECT id, "spaceId", target, "documentId", path, folder, "revisionBefore", "revisionAfter",
      "removedCount", "rewrittenCount", "bytesBefore", "bytesAfter", detail, status, "createdAt"
    FROM koala_memory_cleanings WHERE "spaceId" = ${scope.spaceId} AND id = ${id}`;
  if (!row) throw new ClientError("NOT_FOUND", "Pulizia non trovata.");
  return cleaningView(db, row);
}

/** A person brings a cleaning back once. */
export async function markKoalaMemoryCleaningUndone(db: Db, scope: KoalaCleaningScope, id: string) {
  const changed = await db.$executeRaw`UPDATE koala_memory_cleanings
    SET status = 'undone', "undoneByUserId" = ${scope.userId}, "undoneAt" = now()
    WHERE "spaceId" = ${scope.spaceId} AND id = ${id} AND status = 'applied'`;
  if (!changed)
    throw new ClientError(
      "CONFLICT",
      "Questa pulizia è già stata riportata indietro o non esiste.",
    );
}

/**
 * The revision each document had right after its last cleaning that still stands. A document still
 * at that revision has nothing new to clean.
 */
export async function koalaCleanedRevisions(db: Db, scope: KoalaCleaningScope) {
  const rows = await db.$queryRaw<Array<{ documentId: string; revisionAfter: string | null }>>`
    SELECT DISTINCT ON ("documentId") "documentId", "revisionAfter" FROM koala_memory_cleanings
    WHERE "spaceId" = ${scope.spaceId} AND target = 'document' AND status = 'applied'
    ORDER BY "documentId", "createdAt" DESC, id DESC`;
  return new Map(rows.map((row) => [row.documentId, row.revisionAfter] as const));
}

/**
 * What people brought back: the entries of each document and the copies of sheets the keeper must
 * leave alone from now on, so a cleaning a person refused is not made again the next night.
 */
export async function koalaUndoneCleanings(db: Db, scope: KoalaCleaningScope) {
  const rows = await db.$queryRaw<CleaningRow[]>`
    SELECT id, "spaceId", target, "documentId", path, folder, "revisionBefore", "revisionAfter",
      "removedCount", "rewrittenCount", "bytesBefore", "bytesAfter", detail, status, "createdAt"
    FROM koala_memory_cleanings WHERE "spaceId" = ${scope.spaceId} AND status = 'undone'
    ORDER BY "createdAt" DESC LIMIT 500`;
  const documents = new Map<string, string[]>();
  const sheets = new Set<string>();
  for (const row of rows) {
    if (row.target === "sheet") {
      sheets.add(row.path);
      continue;
    }
    const view = await cleaningView(db, row);
    const detail = view.detail as KoalaCleaningDocumentDetail;
    documents.set(row.documentId!, [
      ...(documents.get(row.documentId!) ?? []),
      ...detail.removed.map((item) => item.text),
      ...detail.rewritten.map((item) => item.from),
    ]);
  }
  return { documents, sheets };
}

/** A save pushed this document past its cap: the keeper will look at it. */
export function requestKoalaMemoryCleaning(db: Db, input: { spaceId: string; documentId: string }) {
  return runAsSystem(
    "memoria pulita: documento oltre il tetto",
    () => db.$executeRaw`INSERT INTO koala_memory_cleaning_due ("documentId", "spaceId")
      VALUES (${input.documentId}, ${input.spaceId})
      ON CONFLICT ("documentId") DO UPDATE SET "requestedAt" = now()`,
  );
}

/** Documents waiting, in the spaces where the keeper is on: one try a day for each. */
export function koalaMemoryCleaningDue(db: Db) {
  return runAsSystem(
    "memoria pulita: documenti in attesa",
    () => db.$queryRaw<Array<{ spaceId: string; documentId: string; actorUserId: string }>>`
      SELECT d."spaceId", d."documentId", s."actorUserId" FROM koala_memory_cleaning_due d
      JOIN koala_memory_keeper_settings s ON s."spaceId" = d."spaceId"
      WHERE s.enabled AND s.cleaning AND s."actorUserId" IS NOT NULL
        AND (d."triedAt" IS NULL OR d."triedAt" < now() - interval '1 day')
      ORDER BY d."requestedAt" LIMIT 50`,
  );
}

/** Marks the try before the work, so a second instance does not repeat it. */
export function claimKoalaMemoryCleaningDue(db: Db, documentIds: readonly string[]) {
  if (!documentIds.length) return Promise.resolve([] as string[]);
  return runAsSystem("memoria pulita: prenota i documenti in attesa", async () => {
    const rows = await db.$queryRaw<Array<{ documentId: string }>>`
      UPDATE koala_memory_cleaning_due SET "triedAt" = now()
      WHERE "documentId" = ANY(${[...documentIds]}::text[])
        AND ("triedAt" IS NULL OR "triedAt" < now() - interval '1 day')
      RETURNING "documentId"`;
    return rows.map((row) => row.documentId);
  });
}

/** The document is back under its cap, or gone: it no longer waits. */
export function finishKoalaMemoryCleaningDue(db: Db, documentIds: readonly string[]) {
  if (!documentIds.length) return Promise.resolve(0);
  return runAsSystem(
    "memoria pulita: documenti puliti",
    () => db.$executeRaw`DELETE FROM koala_memory_cleaning_due
      WHERE "documentId" = ANY(${[...documentIds]}::text[])`,
  );
}

/**
 * Memoria pulita and the search of the memory (23/11/2026): what a cleaning took away leaves the
 * index of the search in the same transaction, so a removed entry is never found between the
 * cleaning and the next pass of the index. Only places are forgotten here, by their keys; the
 * index pass writes the document's lines again at its new revision. The index is the system's:
 * the person's transaction borrows the system's hand for this one statement.
 */
export function forgetKoalaCleanedMemoryPlaces(
  tx: Db,
  spaceId: string,
  sourceKeys: readonly string[],
): Promise<number> {
  if (!sourceKeys.length) return Promise.resolve(0);
  return runAsSystemInTransaction(
    tx,
    "memoria pulita: le voci tolte escono dall'indice della ricerca",
    async () => {
      let removed = 0;
      for (let start = 0; start < sourceKeys.length; start += 500)
        removed += await tx.$executeRaw`DELETE FROM koala_memory_pieces WHERE "spaceId" = ${spaceId}
          AND "sourceKey" IN (${Sql.join(sourceKeys.slice(start, start + 500))})`;
      return removed;
    },
  );
}
