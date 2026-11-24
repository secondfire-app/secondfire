import { isSpaceRulesDocument } from "@rakazo/adapter-kit";
import { byteLength, KoalaKeeperBudget, koalaCleanDocument, koalaCleaningDay } from "@rakazo/core";
import type { KoalaMemoryWriterPreviewCounts, PrismaClient } from "@rakazo/db";
import {
  claimKoalaMemoryWriterPreviews,
  finishKoalaMemoryWriterPreview,
  runAsSystem,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaKeeperModel } from "./koala-memory-keeper.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026). The count before the passage: what
 * the one-time rewrite of a space's memory would change, in numbers and never in words. Nothing is
 * written. It reads every memory document of the space as the service (a person could not read
 * the notes of other people's private chats), and hands back totals only, never a document's name.
 *
 * It uses the checks of the memory cleaning (identical lines, duplicates, superseded values,
 * pairs that disagree), with the model of the person who asked and a ceiling of calls.
 */
const CALL_TIMEOUT_MS = 180_000;
const TIME_MS = 20 * 60_000;
const PENDING_PUBLICATION = /\/publication-[a-f0-9]{64}\.md$/;
const ARCHIVE = /(^|\/)MEMORY\.archive\.md$/;

export type KoalaMemoryWriterPreviewDeps = {
  prisma: PrismaClient;
  model: (scope: { userId: string; spaceId: string }) => Promise<KoalaKeeperModel | null>;
  now?: () => Date;
};

export async function countKoalaMemoryWriterPassage(
  deps: KoalaMemoryWriterPreviewDeps,
  input: { spaceId: string; userId: string | null; maxModelCalls: number; signal?: AbortSignal },
): Promise<KoalaMemoryWriterPreviewCounts> {
  const now = deps.now ?? (() => new Date());
  const started = now();
  const model = input.userId
    ? await deps.model({ userId: input.userId, spaceId: input.spaceId })
    : null;
  const budget = new KoalaKeeperBudget(input.maxModelCalls, started.getTime() + TIME_MS, () =>
    now().getTime(),
  );
  const counts: KoalaMemoryWriterPreviewCounts = {
    documents: 0,
    agentDocuments: 0,
    chatDocuments: 0,
    companyDocuments: 0,
    lines: 0,
    kept: 0,
    merged: 0,
    superseded: 0,
    toConfirm: 0,
    paragraphs: 0,
    bytesBefore: 0,
    bytesAfter: 0,
    incomplete: 0,
    modelCalls: 0,
    model: model ? `${model.provider}/${model.id}` : null,
  };
  await runAsSystem("koala memory writer: count the passage of a space's memory", async () => {
    const documents = (
      await deps.prisma.memoryDocument.findMany({
        where: { spaceId: input.spaceId },
        select: { id: true, scope: true, botId: true, path: true, content: true, updatedAt: true },
      })
    )
      // The rules are written by people only; a pending publication and the archive are not the
      // memory an agent carries.
      .filter(
        (document) =>
          !isSpaceRulesDocument(document) &&
          !PENDING_PUBLICATION.test(document.path) &&
          !ARCHIVE.test(document.path),
      )
      // The fullest first: if the calls run out, they are the ones that weigh most.
      .sort((a, b) => byteLength(b.content) - byteLength(a.content) || a.id.localeCompare(b.id));
    for (const document of documents) {
      if (input.signal?.aborted) break;
      const revisions = await deps.prisma.memoryRevision.findMany({
        where: { documentId: document.id },
        select: { content: true, createdAt: true },
        orderBy: { revision: "asc" },
      });
      const result = await koalaCleanDocument({
        content: document.content,
        revisions,
        updatedAt: document.updatedAt,
        today: koalaCleaningDay(started),
        ...(model
          ? {
              complete: (prompt) =>
                model.complete(
                  prompt,
                  AbortSignal.any(
                    [input.signal, AbortSignal.timeout(CALL_TIMEOUT_MS)].filter(
                      (value): value is AbortSignal => Boolean(value),
                    ),
                  ),
                ),
            }
          : {}),
        take: () => budget.take(),
      });
      if (!result.entries) continue;
      const merged = result.removed.filter((item) => item.reason === "duplicate").length;
      const superseded = result.removed.length - merged;
      counts.documents += 1;
      if (document.scope === "user") counts.companyDocuments += 1;
      else if (document.path.startsWith("koala-use/")) counts.chatDocuments += 1;
      else counts.agentDocuments += 1;
      counts.lines += result.entries;
      counts.merged += merged;
      counts.superseded += superseded;
      counts.toConfirm += result.review.length;
      counts.paragraphs += result.rewritten.length;
      counts.kept += result.entries - result.removed.length;
      counts.bytesBefore += byteLength(document.content);
      counts.bytesAfter += byteLength(result.content);
      if (result.incomplete) counts.incomplete += 1;
    }
  });
  return { ...counts, modelCalls: budget.calls };
}

/** The counts that wait, one after the other. A failure is recorded with its kind, never thrown. */
export async function runKoalaMemoryWriterPreviews(
  deps: KoalaMemoryWriterPreviewDeps,
  signal: AbortSignal,
) {
  const now = deps.now ?? (() => new Date());
  for (const preview of await claimKoalaMemoryWriterPreviews(deps.prisma, now())) {
    if (signal.aborted) return;
    try {
      const counts = await countKoalaMemoryWriterPassage(deps, { ...preview, signal });
      await finishKoalaMemoryWriterPreview(deps.prisma, preview.id, { counts }, now());
    } catch (error) {
      getLogger().error("memory writer preview failed", error);
      await finishKoalaMemoryWriterPreview(
        deps.prisma,
        preview.id,
        { error: "Il conteggio non è riuscito. Chiedilo di nuovo." },
        now(),
      ).catch(() => undefined);
    }
  }
}
