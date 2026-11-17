import type {
  AdapterContext,
  MemoryCommitRequest,
  MemoryExportRequest,
  MemoryReadRequest,
  MemoryRemoveRequest,
  MemoryRevision,
  MemorySearchRequest,
  MemorySearchResult,
  MemorySnapshot,
  MemoryStore,
  PortableFile,
} from "@rakazo/adapter-kit";
import {
  isSpaceRulesDocument,
  isSpaceRulesPath,
  MEMORY_REVISION_CONFLICT_ERROR,
  SPACE_RULES_WRITE_ERROR,
} from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import {
  koalaUseMemoryPath,
  koalaUseOperation,
  koalaUseOrigin,
  koalaUseRecordOrigin,
  Prisma,
  spaceRulesDocumentId,
  withTransactionRetry,
} from "@rakazo/db";
import { koalaUseMemoryEdit, koalaUseMemoryRead, koalaUseMemoryView } from "./koala-use-memory.js";

/** Memory is the Space's: every member's runs read and write the same documents. */
export class MarkdownMemoryStore implements MemoryStore {
  constructor(private readonly prisma: PrismaClient) {}

  describe() {
    return {
      id: "markdown",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, revisions: true, markdownPortable: true },
    };
  }

  async read(request: MemoryReadRequest, context: AdapterContext): Promise<MemorySnapshot> {
    return koalaUseOperation(() => this.readDocuments(request, context));
  }

  private async readDocuments(
    request: MemoryReadRequest,
    context: AdapterContext,
  ): Promise<MemorySnapshot> {
    const documents = await this.prisma.memoryDocument.findMany({
      where: {
        spaceId: context.spaceId,
        scope: request.scope,
        ...(request.scope === "user"
          ? {
              botId: null,
              // Legacy agent-written rules must not become instructions before Memory is opened.
              NOT: { path: "RULES.md", revisions: { some: { sourceRunId: { not: null } } } },
            }
          : request.botId
            ? { botId: request.botId }
            : {}),
        ...(await koalaUseMemoryRead(this.prisma, context, request)),
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
    });
    return {
      documents: (await koalaUseMemoryView(this.prisma, context, documents)).map((doc) => ({
        id: doc.id,
        path: doc.path,
        content: doc.content,
        revision: doc.revision,
        updatedAt: doc.updatedAt.toISOString(),
        ...(doc.koalaUse ? { koalaUse: doc.koalaUse } : {}),
      })),
    };
  }

  async search(
    request: MemorySearchRequest,
    context: AdapterContext,
  ): Promise<MemorySearchResult[]> {
    const documents = await this.prisma.memoryDocument.findMany({
      where: {
        spaceId: context.spaceId,
        ...(request.scope === "all" ? {} : { scope: request.scope }),
        ...(request.botId ? { botId: request.botId } : {}),
        ...(await koalaUseMemoryRead(this.prisma, context)),
      },
    });
    const q = request.query.toLowerCase();
    return (await koalaUseMemoryView(this.prisma, context, documents))
      .filter((doc) => doc.content.toLowerCase().includes(q) || doc.path.toLowerCase().includes(q))
      .map((doc) => ({
        path: doc.path,
        snippet: snippet(doc.content, q),
        score: 1,
      }));
  }

  async commit(request: MemoryCommitRequest, context: AdapterContext): Promise<MemoryRevision> {
    const rules = isSpaceRulesDocument(request);
    if (
      isSpaceRulesPath(request.path) &&
      (context.botId || context.runId || request.sourceRunId || request.sourceThreadId)
    ) {
      throw new Error(SPACE_RULES_WRITE_ERROR);
    }
    // A save replaces the current content and appends its history atomically.
    // Conflicts retry the whole transaction so revision numbers use fresh state.
    return withTransactionRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          const origin = await koalaUseOrigin(tx, context, true);
          const path = koalaUseMemoryPath(request.path, origin);
          if (rules) {
            const member = await tx.spaceMember.findUnique({
              where: { spaceId_userId: { spaceId: context.spaceId, userId: context.userId } },
            });
            if (!member) throw new Error(SPACE_RULES_WRITE_ERROR);
          }
          const existing = await tx.memoryDocument.findFirst({
            where: {
              spaceId: context.spaceId,
              scope: request.scope,
              botId: request.botId ?? null,
              path,
            },
          });
          await koalaUseMemoryEdit(tx, context, request.path, existing);
          if (request.expectedRevision !== undefined) {
            const live = existing?.revision ?? 0;
            if (live !== request.expectedRevision) throw new Error(MEMORY_REVISION_CONFLICT_ERROR);
          }
          const doc = existing
            ? await tx.memoryDocument.update({
                where: { id: existing.id },
                data: { content: request.content, revision: existing.revision + 1 },
              })
            : await tx.memoryDocument.create({
                data: {
                  ...(rules ? { id: spaceRulesDocumentId(context.spaceId) } : {}),
                  spaceId: context.spaceId,
                  userId: context.userId,
                  botId: request.botId,
                  scope: request.scope,
                  path,
                  content: request.content,
                },
              });
          if (!existing) await koalaUseRecordOrigin(tx, "memory", doc.id, origin);
          await tx.memoryRevision.create({
            data: {
              documentId: doc.id,
              revision: doc.revision,
              content: request.content,
              sourceRunId: request.sourceRunId,
              sourceThreadId: request.sourceThreadId,
            },
          });
          return { id: doc.id, path: doc.path, revision: doc.revision, content: doc.content };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
  }

  async remove(
    request: MemoryRemoveRequest,
    context: AdapterContext,
  ): Promise<{ removed: boolean }> {
    if (isSpaceRulesDocument(request))
      throw new Error("Space rules cannot be deleted; edit their content instead.");
    if ((context.botId || context.runId) && isSpaceRulesPath(request.path))
      throw new Error(SPACE_RULES_WRITE_ERROR);
    // Revisions cascade with the document row.
    const { count } = await this.prisma.memoryDocument.deleteMany({
      where: {
        ...(request.id ? { id: request.id } : {}),
        spaceId: context.spaceId,
        scope: request.scope,
        botId: request.botId ?? null,
        path: request.path,
        ...(await koalaUseMemoryRead(this.prisma, context, request)),
      },
    });
    return { removed: count > 0 };
  }

  async *exportMarkdown(
    request: MemoryExportRequest,
    context: AdapterContext,
  ): AsyncIterable<PortableFile> {
    const snapshot = await this.read(
      { scope: request.scope === "all" ? "user" : request.scope, botId: request.botId },
      context,
    );
    for (const doc of snapshot.documents) {
      yield { path: doc.path, content: new TextEncoder().encode(doc.content) };
    }
  }

  async importMarkdown(
    files: AsyncIterable<PortableFile>,
    context: AdapterContext,
  ): Promise<MemoryRevision> {
    let last: MemoryRevision | undefined;
    for await (const file of files) {
      last = await this.commit(
        {
          scope: "user",
          path: file.path,
          content: new TextDecoder().decode(file.content),
        },
        context,
      );
    }
    if (!last) throw new Error("No memory files to import");
    return last;
  }
}

function snippet(content: string, q: string): string {
  const idx = content.toLowerCase().indexOf(q);
  if (idx < 0) return content.slice(0, 140);
  return content.slice(Math.max(0, idx - 40), idx + q.length + 80);
}
