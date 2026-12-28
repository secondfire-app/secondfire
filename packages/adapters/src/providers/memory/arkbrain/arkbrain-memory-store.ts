import type {
  AdapterContext,
  MemoryCommitRequest,
  MemoryEditContext,
  MemoryExportRequest,
  MemoryReadRequest,
  MemoryRemoveRequest,
  MemoryRevision,
  MemorySearchRequest,
  MemoryStore,
  PortableFile,
  SecretStore,
} from "@secondfire/adapter-kit";
import { MemoryRevisionConflictError } from "@secondfire/adapter-kit";
import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { assertCanChangeLockedBot, lockOwner } from "@secondfire/db";
import {
  markRestrictedMemory,
  markRestrictedMemoryWrite,
} from "@secondfire/secondfire/memory/restricted-memory";
import * as z from "zod";
import { withArkbrainAccess } from "./arkbrain-access.js";
import {
  arkbrainSensitivity,
  documentError,
  documentIndex,
  documentUrl,
  listDocuments,
  memoryContentHash,
  memoryWriteKey,
  privateSpaceMetadata,
  readDocument,
  writeDocument,
} from "./arkbrain-documents.js";
import type { MemoryConnection } from "./organization-memory.js";
import { readBoth } from "./secondfire-labels.js";

const notes = "secondfire-note";
const proposals = "secondfire-team-learning";
const results = z.array(
  z.object({
    id: z.uuid(),
    path: z.string(),
    text: z.string(),
    score: z.number(),
    sensitivity: arkbrainSensitivity,
  }),
);

type DocumentAccess = Parameters<Parameters<typeof withArkbrainAccess>[5]>[0];
type NoteOwner = Pick<MemoryReadRequest, "scope" | "botId" | "memberUserId">;
type ArkbrainNote = {
  id: string;
  scope: NoteOwner["scope"];
  botId: string | null;
  path: string;
  content: string;
  revision: number;
  updatedAt: string;
  masked?: boolean;
};

function matches(metadata: Record<string, unknown>, owner: Partial<NoteOwner>, spaceId: string) {
  return (
    metadata.spaceId === spaceId &&
    (owner.scope === undefined || metadata.scope === owner.scope) &&
    (owner.botId === undefined || metadata.botId === owner.botId)
  );
}

export class ArkbrainMemoryStore implements MemoryStore {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secrets: Pick<SecretStore, "load">,
    private readonly connection: MemoryConnection,
  ) {}

  describe() {
    return {
      id: "arkbrain",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { search: true, revisions: true, markdownPortable: true },
    };
  }

  private async access<T>(
    context: AdapterContext,
    operation: Parameters<typeof withArkbrainAccess<T>>[5],
    writing = false,
  ) {
    try {
      return await withArkbrainAccess(
        this.prisma,
        this.secrets,
        this.connection,
        context,
        context.runId ? "agent" : "human",
        operation,
        writing,
      );
    } catch (error) {
      documentError(error);
    }
  }

  private scope(access: DocumentAccess, owner: NoteOwner, context: AdapterContext) {
    if (owner.scope !== "member") return access.group_scope;
    if (!owner.botId || (owner.memberUserId && owner.memberUserId !== context.userId))
      throw new ClientError("FORBIDDEN", "Private memory belongs to its member.");
    return access.person_scope;
  }

  async list(
    owner: Partial<NoteOwner> & { path?: string },
    context: AdapterContext,
  ): Promise<ArkbrainNote[]> {
    return this.access(context, async (access, client) => {
      const scope =
        owner.scope === "member"
          ? this.scope(access, { ...owner, scope: "member" }, context)
          : access.group_scope;
      const rows = await listDocuments(client, { scope_id: scope, label: notes }, async (rows) => {
        if (context.runId) await markRestrictedMemory(this.prisma, context, rows);
      });
      const documents: ArkbrainNote[] = [];
      for (const row of rows) {
        if (
          !matches(row.metadata, owner, context.spaceId) ||
          (owner.path && row.path !== owner.path)
        )
          continue;
        const doc = await readDocument(client, row.id);
        if (
          doc?.state !== "active" ||
          !doc.labels.includes(notes) ||
          doc.scope_id !== scope ||
          !matches(doc.metadata, owner, context.spaceId) ||
          (owner.path && doc.path !== owner.path)
        )
          continue;
        if (context.runId) await markRestrictedMemory(this.prisma, context, [doc]);
        const noteScope = z.enum(["user", "bot", "member"]).parse(doc.metadata.scope);
        documents.push({
          id: doc.id,
          scope: noteScope,
          botId: typeof doc.metadata.botId === "string" ? doc.metadata.botId : null,
          path: doc.path,
          content: doc.body,
          revision: doc.revision,
          updatedAt: doc.created_at,
          ...(doc.masked && { masked: true }),
        });
      }
      return documents;
    });
  }

  async findPrivateNote(id: string, context: AdapterContext) {
    return this.access(context, async (access, client) => {
      const row = await readDocument(client, id);
      if (
        row?.state !== "active" ||
        !row.labels.includes(notes) ||
        row.scope_id !== access.person_scope ||
        !matches(row.metadata, { scope: "member" }, context.spaceId) ||
        typeof row.metadata.botId !== "string"
      )
        return;
      if (context.runId) await markRestrictedMemory(this.prisma, context, [row]);
      return { id, scope: "member" as const, botId: row.metadata.botId, path: row.path };
    });
  }

  async read(request: MemoryReadRequest, context: AdapterContext) {
    return { documents: await this.list(request, context) };
  }

  async search(request: MemorySearchRequest, context: AdapterContext) {
    if (!request.query.trim()) return [];
    return this.access(context, async (access, client) => {
      const limit = 10;
      const hits = await readBoth(
        [
          request.botId ? `secondfire-note-bot:${request.botId}` : notes,
          ...(request.scope === "all" ? [] : [`secondfire-note-scope:${request.scope}`]),
        ],
        (labels) =>
          client("POST", "/v1/search", results, {
            query: [...request.query].slice(0, 3200).join(""),
            scope_id: access.group_scope,
            targets: ["documents"],
            labels,
            limit,
          }),
        async (rows) => {
          if (context.runId) await markRestrictedMemory(this.prisma, context, rows);
        },
        { score: (row) => row.score, limit },
      );
      return hits.map(({ path, text, score }) => ({ path, snippet: text, score }));
    });
  }

  async commit(request: MemoryCommitRequest, context: MemoryEditContext) {
    const { path, content, scope, botId } = request;
    if (context.manualEdit && scope === "bot" && botId)
      await assertCanChangeLockedBot(this.prisma, context, botId);
    return this.prisma.$transaction(
      async (tx) => {
        // Arkbrain document paths are not unique and its idempotency keys are per author.
        await lockOwner(
          tx,
          context.spaceId,
          JSON.stringify([
            scope,
            botId,
            request.memberUserId ?? (scope === "member" ? context.userId : null),
            path,
          ]),
        );
        const [existing] = await this.list(
          { scope, botId, memberUserId: request.memberUserId, path },
          context,
        );
        const current = existing?.revision ?? 0;
        if (request.expectedRevision !== undefined && request.expectedRevision !== current)
          throw new MemoryRevisionConflictError();
        return this.access(
          context,
          async (access, client) => {
            const saved = await writeDocument(
              client,
              "PUT",
              existing ? documentUrl(existing.id) : documentIndex,
              {
                body: content,
                sensitivity: 1,
                sensitivity_ceiling: 1,
                editable_by: "members",
                idempotency_key:
                  request.idempotencyKey ??
                  memoryWriteKey(
                    "note",
                    context.spaceId,
                    scope,
                    botId ?? "",
                    path,
                    String(current),
                    existing?.id ?? "",
                    content,
                  ),
                path,
                title: path,
                labels: [
                  notes,
                  `secondfire-note-scope:${scope}`,
                  ...(botId ? [`secondfire-note-bot:${botId}`] : []),
                ],
                metadata: {
                  scope,
                  spaceId: context.spaceId,
                  ...(botId && { botId }),
                  ...(scope === "member" && privateSpaceMetadata(context.spaceId)),
                },
                ...(existing
                  ? { expected_revision: current }
                  : {
                      scope_id: this.scope(access, request, context),
                      ...(scope !== "member" && { space_id: access.remote_space_id }),
                      audience: scope === "member" ? "person" : "team",
                    }),
              },
            );
            await markRestrictedMemoryWrite(this.prisma, context, saved);
            if (!saved.readable)
              return {
                id: saved.id,
                path,
                revision: 0,
                content: "",
                readable: false,
                masked: saved.masked,
              };
            const doc = saved.masked ? await readDocument(client, saved.id) : undefined;
            if (doc && context.runId) await markRestrictedMemory(this.prisma, context, [doc]);
            if (saved.masked && (!doc || doc.revision !== saved.revision || !doc.masked))
              throw new MemoryRevisionConflictError();
            if (memoryContentHash(doc?.body ?? content) !== saved.content_hash)
              throw new MemoryRevisionConflictError();
            return {
              id: saved.id,
              path,
              revision: saved.revision,
              content: doc?.body ?? content,
              masked: saved.masked,
            };
          },
          true,
        );
      },
      { timeout: 60_000 },
    );
  }

  async remove(request: MemoryRemoveRequest, context: MemoryEditContext) {
    if (context.manualEdit && request.scope === "bot" && request.botId)
      await assertCanChangeLockedBot(this.prisma, context, request.botId);
    const existing = (await this.list(request, context)).find(
      ({ id }) => !request.id || request.id === id,
    );
    if (!existing) return { removed: false };
    await this.access(
      context,
      (_access, client) =>
        writeDocument(
          client,
          "DELETE",
          `${documentUrl(existing.id)}?expected_revision=${existing.revision}`,
        ),
      true,
    );
    return { removed: true };
  }

  async *exportMarkdown(
    request: MemoryExportRequest,
    context: AdapterContext,
  ): AsyncIterable<PortableFile> {
    const docs = await this.list(
      { scope: request.scope === "all" ? "user" : request.scope, botId: request.botId },
      context,
    );
    for (const doc of docs)
      yield { path: doc.path, content: new TextEncoder().encode(doc.content) };
  }

  async importMarkdown(files: AsyncIterable<PortableFile>, context: AdapterContext) {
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
    if (!last) throw new ClientError("BAD_REQUEST", "No memory files to import.");
    return last;
  }

  async propose(botId: string, content: string, context: AdapterContext) {
    if (!context.runId || context.privateMemberUserId !== context.userId)
      throw new ClientError("FORBIDDEN", "Propose team learning from a private chat.");
    const key = memoryWriteKey("koala-team-learning", context.runId, botId, content);
    return this.access(
      context,
      async (access, client) => {
        const saved = await writeDocument(client, "PUT", documentIndex, {
          scope_id: access.group_scope,
          space_id: access.remote_space_id,
          audience: "team",
          state: "review",
          editable_by: "members",
          sensitivity: 1,
          sensitivity_ceiling: 1,
          path: `team-learning/${key}.md`,
          title: "Team learning",
          body: content,
          labels: [proposals, notes, "secondfire-note-scope:bot", `secondfire-note-bot:${botId}`],
          metadata: { botId, spaceId: context.spaceId, scope: "bot" },
          idempotency_key: key,
        });
        await markRestrictedMemoryWrite(this.prisma, context, saved);
        return saved;
      },
      true,
    );
  }
}
