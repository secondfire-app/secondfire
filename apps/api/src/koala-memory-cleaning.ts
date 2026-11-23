import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { isSpaceRulesDocument } from "@rakazo/contracts";
import type { KoalaCleaningPrompt, KoalaKeeperBudget } from "@rakazo/core";
import {
  byteLength,
  ClientError,
  koalaCleanDocument,
  koalaCleaningEntries,
  koalaMemoryNoteLines,
} from "@rakazo/core";
import type {
  KoalaCleaningDocumentDetail,
  KoalaCleaningSheetDetail,
  KoalaCleaningView,
  PrismaClient,
} from "@rakazo/db";
import {
  fileKoalaKeeperRequest,
  forgetKoalaCleanedMemoryPlaces,
  koalaCleanedRevisions,
  koalaFilterBotFacet,
  koalaUndoneCleanings,
  markKoalaMemoryCleaningUndone,
  Prisma,
  recordKoalaMemoryCleaning,
  withTransactionRetry,
} from "@rakazo/db";
import { commitMemoryInTransaction } from "@rakazo/memory";
import type { MemoryFiles } from "./memory-files.js";

/**
 * Koala fork, memoria pulita (23/11/2026). The keeper cleans the memory documents the person who
 * turned it on may read: an agent's notes, the notes of a chat, the common documents of the space.
 * One document at a time: the model is given one document and nothing else, so an entry of a
 * private chat is never compared or merged with another enclosure. Every function here runs inside
 * that person's tenant context, and the database's own barriers choose the documents.
 */
type Scope = { spaceId: string; userId: string };
type Model = {
  complete(prompt: KoalaCleaningPrompt, signal: AbortSignal): Promise<string>;
};

export type KoalaCleanedDocument = {
  documentId: string;
  botId: string | null;
  path: string;
  bytesBefore: number;
  bytesAfter: number;
  entries: number;
  removed: number;
  /** Of the removed: the entries said twice, and the ones with a newer value. */
  duplicates: number;
  superseded: number;
  rewritten: number;
  asked: number;
  /** A model call was refused by the budget, failed, or gave an answer the code could not read. */
  incomplete: boolean;
  /** False in a preview, and when someone saved the document while the keeper was reading it. */
  written: boolean;
};

const PENDING_PUBLICATION = /(?:^|\/)publication-[a-f0-9]{64}\.md$/;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const context = (scope: Scope, signal: AbortSignal) => ({
  operationId: "koala-memory-cleaning",
  traceId: "koala-memory-cleaning",
  spaceId: scope.spaceId,
  userId: scope.userId,
  signal,
});

export async function koalaCleanMemoryDocuments(
  deps: { prisma: PrismaClient },
  input: {
    scope: Scope;
    runId: string | null;
    today: string;
    /** Asked for only when a document has entries to clean; null when no model is connected. */
    model: () => Promise<Model | null>;
    budget: KoalaKeeperBudget;
    signal: AbortSignal;
    /** Only documents changed after this instant; null reads them all. */
    since: Date | null;
    /** Only these documents, whenever they changed: the ones past their cap. */
    only?: ReadonlySet<string>;
    /** Count what a cleaning would do and write nothing. */
    dryRun: boolean;
  },
): Promise<KoalaCleanedDocument[]> {
  const { prisma } = deps;
  const { scope } = input;
  const found = await prisma.memoryDocument.findMany({
    where: { spaceId: scope.spaceId, ...(input.only ? { id: { in: [...input.only] } } : {}) },
    select: {
      id: true,
      scope: true,
      botId: true,
      path: true,
      content: true,
      revision: true,
      updatedAt: true,
    },
  });
  const cleaned = await koalaCleanedRevisions(prisma, scope);
  const undone = await koalaUndoneCleanings(prisma, scope);
  const documents = (await koalaFilterBotFacet(prisma, scope, found, "memory"))
    .filter(
      (document) =>
        // The space rules are written by people only; a pending publication is not memory yet.
        !isSpaceRulesDocument(document) &&
        !PENDING_PUBLICATION.test(document.path) &&
        (input.only || input.since === null || document.updatedAt > input.since) &&
        koalaCleaningEntries(document.content, [], document.updatedAt).length > 0,
    )
    // The fullest first: they cost the most context in every turn.
    .sort((a, b) => byteLength(b.content) - byteLength(a.content) || a.id.localeCompare(b.id));

  const done: KoalaCleanedDocument[] = [];
  // A document still at the revision the keeper last read in full has nothing new to clean.
  const fresh = (document: (typeof documents)[number]) =>
    cleaned.get(document.id) !== String(document.revision);
  const model = documents.some(fresh) ? await input.model() : null;
  for (const document of documents) {
    if (input.signal.aborted) break;
    if (!fresh(document)) {
      // A preview still counts it: it is part of what the agent carries.
      if (input.dryRun) {
        const bytes = byteLength(document.content);
        done.push({
          documentId: document.id,
          botId: document.botId,
          path: document.path,
          bytesBefore: bytes,
          bytesAfter: bytes,
          entries: koalaCleaningEntries(document.content, [], document.updatedAt).length,
          removed: 0,
          duplicates: 0,
          superseded: 0,
          rewritten: 0,
          asked: 0,
          incomplete: false,
          written: false,
        });
      }
      continue;
    }
    const revisions = await prisma.memoryRevision.findMany({
      where: { documentId: document.id },
      orderBy: { revision: "asc" },
      select: { content: true, createdAt: true },
    });
    const result = await koalaCleanDocument({
      content: document.content,
      revisions,
      updatedAt: document.updatedAt,
      today: input.today,
      protect: undone.documents.get(document.id) ?? [],
      ...(model
        ? { complete: (prompt: KoalaCleaningPrompt) => model.complete(prompt, input.signal) }
        : {}),
      take: () => input.budget.take(),
    });
    const row: KoalaCleanedDocument = {
      documentId: document.id,
      botId: document.botId,
      path: document.path,
      bytesBefore: byteLength(document.content),
      bytesAfter: byteLength(result.content),
      entries: result.entries,
      removed: result.removed.length,
      duplicates: result.removed.filter((item) => item.reason === "duplicate").length,
      superseded: result.removed.filter((item) => item.reason === "superseded").length,
      rewritten: result.rewritten.length,
      asked: 0,
      incomplete: result.incomplete,
      written: false,
    };
    if (input.dryRun) {
      done.push({ ...row, asked: result.review.length });
      continue;
    }
    let revision = document.revision;
    if (result.content !== document.content) {
      try {
        // The new revision and its trace are written together or not at all.
        revision = await withTransactionRetry(() =>
          prisma.$transaction(
            async (tx) => {
              const saved = await commitMemoryInTransaction(
                tx,
                {
                  scope: document.scope as "bot" | "user",
                  botId: document.botId ?? undefined,
                  path: document.path,
                  content: result.content,
                  expectedRevision: document.revision,
                },
                context(scope, input.signal),
              );
              // The search never finds an entry this cleaning took away, not even for a minute.
              await forgetKoalaCleanedMemoryPlaces(
                tx,
                scope.spaceId,
                koalaStaleNotePlaces(document.id, document.content, result.content),
              );
              // Recorded even with nothing removed (dates only): the revision the keeper read.
              await recordKoalaMemoryCleaning(tx, scope, {
                target: "document",
                documentId: document.id,
                keeperRunId: input.runId,
                path: document.path,
                revisionBefore: String(document.revision),
                revisionAfter: String(saved.revision),
                removedCount: result.removed.length,
                rewrittenCount: result.rewritten.length,
                bytesBefore: row.bytesBefore,
                bytesAfter: row.bytesAfter,
                detail: { removed: result.removed, rewritten: result.rewritten },
              });
              return saved.revision;
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          ),
        );
        row.written = true;
      } catch (error) {
        // Someone saved meanwhile: the next run starts from their version, nothing is lost.
        if (!(error instanceof MemoryRevisionConflictError)) throw error;
        done.push({
          ...row,
          removed: 0,
          duplicates: 0,
          superseded: 0,
          rewritten: 0,
          bytesAfter: row.bytesBefore,
        });
        continue;
      }
    } else if (model && !result.incomplete)
      // Read in full and left as it is: remembered, so Sunday does not ask the model again until
      // someone changes the document. A person sees only cleanings that removed something.
      await recordKoalaMemoryCleaning(prisma, scope, {
        target: "document",
        documentId: document.id,
        keeperRunId: input.runId,
        path: document.path,
        revisionBefore: String(document.revision),
        revisionAfter: String(document.revision),
        removedCount: 0,
        rewrittenCount: 0,
        bytesBefore: row.bytesBefore,
        bytesAfter: row.bytesBefore,
        detail: { removed: [], rewritten: [] },
      });
    // Two entries that disagree with no date to tell which holds: a person decides.
    for (const item of result.review) {
      const filed = await fileKoalaKeeperRequest(prisma, scope, {
        keeperRunId: input.runId,
        kind: "contradiction",
        fingerprint: sha256(
          JSON.stringify([
            "document",
            document.id,
            ...[item.first, item.second].map((text) => text.toLowerCase()).sort(),
          ]),
        ),
        first: { path: document.path, revision: String(revision), quote: item.first },
        second: { path: document.path, revision: String(revision), quote: item.second },
        question: item.question,
        documentId: document.id,
      });
      if (filed) row.asked++;
    }
    done.push(row);
  }
  return done;
}

/** Counts for each agent, never a word of the documents: what the preview keeps and shows. */
export type KoalaCleaningPreviewRow = {
  /** Null gathers the common documents of the space. */
  botId: string | null;
  documents: number;
  bytes: number;
  entries: number;
  removable: number;
  /** Of the removable: entries said twice, and entries with a newer value. */
  duplicates: number;
  superseded: number;
  /** Questions the cleaning would open in «Da rivedere». */
  questions: number;
  rewritable: number;
  bytesAfter: number;
  /** Documents the budget did not reach, or whose model answer could not be read. */
  incomplete: number;
};

export function koalaCleaningPreviewRows(documents: readonly KoalaCleanedDocument[]) {
  const rows = new Map<string, KoalaCleaningPreviewRow>();
  for (const document of documents) {
    const key = document.botId ?? "";
    const row = rows.get(key) ?? {
      botId: document.botId,
      documents: 0,
      bytes: 0,
      entries: 0,
      removable: 0,
      duplicates: 0,
      superseded: 0,
      questions: 0,
      rewritable: 0,
      bytesAfter: 0,
      incomplete: 0,
    };
    rows.set(key, {
      ...row,
      documents: row.documents + 1,
      bytes: row.bytes + document.bytesBefore,
      entries: row.entries + document.entries,
      removable: row.removable + document.removed,
      duplicates: row.duplicates + document.duplicates,
      superseded: row.superseded + document.superseded,
      questions: row.questions + document.asked,
      rewritable: row.rewritable + document.rewritten,
      bytesAfter: row.bytesAfter + document.bytesAfter,
      incomplete: row.incomplete + Number(document.incomplete),
    });
  }
  return [...rows.values()].sort((a, b) => b.bytes - a.bytes);
}

const undated = (text: string) => text.replace(/^\d{4}-\d{2}-\d{2}:\s+/, "");

/**
 * The places of the search index («note:<document>:<line>») whose line is no longer in the
 * document after a change. A line that stayed, with or without its date in front, keeps its
 * place until the index pass reads the document again; a line said twice keeps one place for
 * each time it is still there.
 */
export function koalaStaleNotePlaces(documentId: string, before: string, after: string): string[] {
  const left = new Map<string, number>();
  for (const { text } of koalaMemoryNoteLines(after))
    left.set(undated(text), (left.get(undated(text)) ?? 0) + 1);
  return koalaMemoryNoteLines(before).flatMap(({ line, text }) => {
    const count = left.get(undated(text)) ?? 0;
    if (count > 0) {
      left.set(undated(text), count - 1);
      return [];
    }
    return [`note:${documentId}:${line}`];
  });
}

/**
 * Brings a cleaning of a memory document back. If nobody touched the document since, it returns
 * to the text it had before; if someone did, the removed entries are added again at the end, so
 * what was written after the cleaning stays too.
 */
export async function undoKoalaDocumentCleaning(
  deps: { prisma: PrismaClient },
  scope: Scope,
  cleaning: KoalaCleaningView,
): Promise<"restored" | "readded"> {
  const { prisma } = deps;
  const detail = cleaning.detail as KoalaCleaningDocumentDetail;
  const signal = new AbortController().signal;
  try {
    return await withTransactionRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const document = await tx.memoryDocument.findFirst({
            where: { id: cleaning.documentId ?? "", spaceId: scope.spaceId },
          });
          if (!document) throw new ClientError("NOT_FOUND", "Documento di memoria non trovato.");
          const before =
            String(document.revision) === cleaning.revisionAfter
              ? await tx.memoryRevision.findFirst({
                  where: { documentId: document.id, revision: Number(cleaning.revisionBefore) },
                  select: { content: true },
                })
              : null;
          const present = new Set(document.content.replace(/\r\n?/g, "\n").split("\n"));
          const missing = detail.removed
            .map((item) => item.text)
            .filter((text) => !present.has(text));
          const content =
            before?.content ??
            (missing.length
              ? `${document.content}${document.content.endsWith("\n") || !document.content ? "" : "\n"}${missing.join("\n")}\n`
              : document.content);
          if (content !== document.content) {
            await commitMemoryInTransaction(
              tx,
              {
                scope: document.scope as "bot" | "user",
                botId: document.botId ?? undefined,
                path: document.path,
                content,
                expectedRevision: document.revision,
              },
              context(scope, signal),
            );
            // Lines the return changed leave the index now; the index pass reads the rest again.
            await forgetKoalaCleanedMemoryPlaces(
              tx,
              scope.spaceId,
              koalaStaleNotePlaces(document.id, document.content, content),
            );
          }
          await markKoalaMemoryCleaningUndone(tx, scope, cleaning.id);
          return before ? ("restored" as const) : ("readded" as const);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  } catch (error) {
    if (error instanceof MemoryRevisionConflictError)
      throw new ClientError("CONFLICT", "Il documento è cambiato proprio adesso. Riprova.");
    throw error;
  }
}

/**
 * Brings a deleted copy of a sheet back, and its links where the linking sheet has not changed
 * since. A link left on the sheet that stayed still opens the same text.
 */
export async function undoKoalaSheetCleaning(
  deps: { prisma: PrismaClient },
  files: MemoryFiles,
  scope: Scope,
  cleaning: KoalaCleaningView,
): Promise<{ linksLeft: number }> {
  const detail = cleaning.detail as KoalaCleaningSheetDetail;
  try {
    await files.write({ path: cleaning.path, content: detail.content, expectedRevision: null });
  } catch (error) {
    if (error instanceof ORPCError && error.code === "CONFLICT")
      throw new ClientError(
        "CONFLICT",
        "Esiste già un foglio con questo nome: la copia eliminata non è stata rimessa.",
      );
    throw error;
  }
  let linksLeft = 0;
  for (const link of detail.links) {
    try {
      const sheet = await files.read(link.path);
      const intact =
        sheet.revision === link.revisionAfter &&
        link.edits.every(
          (edit) => sheet.content.slice(edit.start, edit.start + edit.to.length) === edit.to,
        );
      if (!intact) {
        linksLeft += link.edits.length;
        continue;
      }
      let content = sheet.content;
      // From the end, so earlier offsets stay valid.
      for (const edit of [...link.edits].sort((a, b) => b.start - a.start))
        content =
          content.slice(0, edit.start) + edit.from + content.slice(edit.start + edit.to.length);
      await files.write({ path: link.path, content, expectedRevision: sheet.revision });
    } catch (error) {
      if (!(error instanceof ORPCError)) throw error;
      linksLeft += link.edits.length;
    }
  }
  await markKoalaMemoryCleaningUndone(deps.prisma, scope, cleaning.id);
  return { linksLeft };
}
