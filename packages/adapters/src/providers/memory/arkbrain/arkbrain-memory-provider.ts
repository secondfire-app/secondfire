import type {
  AdapterContext,
  SecretStore,
  SemanticMemoryProvider,
  SemanticMemoryRecallRequest,
  SemanticMemorySaveRequest,
} from "@rakazo/adapter-kit";
import { RetryJobLaterError } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import { markRestrictedMemory } from "@rakazo/koala-pilot/memory/restricted-memory";
import * as z from "zod";
import { MemoryStoreUnavailableError } from "../../../memory/koala-memory-errors.js";
import { withArkbrainAccess } from "./arkbrain-access.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { arkbrainSensitivity, memoryWriteKey } from "./arkbrain-documents.js";
import { purgeSpaceEvents } from "./arkbrain-event-purges.js";
import { arkbrainEventFailure, conversationExpiry, writeArkbrainEvent } from "./arkbrain-events.js";
import type { MemoryConnection, MemoryDatabase } from "./organization-memory.js";
import { organizationMemoryIdentity } from "./organization-memory.js";

const searchResults = z.array(
  z.object({
    id: z.uuid(),
    text: z.string(),
    source: z.string(),
    scope_id: z.uuid(),
    score: z.number(),
    occurred_at: z.string(),
    sensitivity: arkbrainSensitivity,
  }),
);

export function createArkbrainMemoryProvider(
  db: Pick<MemoryDatabase, "$queryRaw" | "secret" | "$executeRaw">,
  secrets: Pick<SecretStore, "load">,
  connection: MemoryConnection,
): SemanticMemoryProvider {
  const write = (
    request: SemanticMemorySaveRequest,
    context: AdapterContext,
    key: string,
    occurredAt?: string,
  ) =>
    withArkbrainAccess(db, secrets, connection, context, "agent", (access, client) => {
      if (!access.channel_id) throw new MemoryStoreUnavailableError();
      const privateRoom = Boolean(context.privateMemberUserId);
      return writeArkbrainEvent(client, {
        text: request.content,
        source: request.botId,
        channel_id: access.channel_id,
        scope_id: privateRoom ? access.person_scope : access.group_scope,
        ...(privateRoom
          ? { audience: "person" }
          : {
              audience: "team",
              group_id: access.group_id,
              space_id: access.remote_space_id,
            }),
        sensitivity: 1,
        ...(request.source.kind === "durable" ? { sensitivity_ceiling: 1 } : {}),
        idempotency_key: key,
        occurred_at: occurredAt,
        expires_at: occurredAt ? conversationExpiry(occurredAt) : undefined,
        metadata: {
          spaceId: context.spaceId,
          writer: memoryWriteKey("event-writer", access.person_id),
          botId: request.botId,
          threadId: context.threadId,
          generation: request.source.kind === "history" ? request.source.generation : undefined,
        },
      });
    });
  return {
    connectionIdentity: organizationMemoryIdentity(connection),
    describe: () => ({
      id: "arkbrain",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: {
        recall: true,
        save: true,
        purgeHistory: true,
        sharedScope: true,
        privateMemberScope: true,
        recallEachRun: true,
        purgesByThread: true,
      },
    }),
    async recall(request: SemanticMemoryRecallRequest, context: AdapterContext) {
      if (!request.query.trim()) return { ok: true, value: [] };
      try {
        return await withArkbrainAccess(
          db,
          secrets,
          connection,
          context,
          "agent",
          async (access, client) => {
            const scope = context.privateMemberUserId ? access.person_scope : access.group_scope;
            const hits = await client("POST", "/v1/search", searchResults, {
              query: [...request.query].slice(0, 3200).join(""),
              limit: Math.min(50, Math.max(1, request.limit)),
              scope_id: scope,
              ...(request.scope === "isolated" ? { source: request.botId } : {}),
            });
            await markRestrictedMemory(db, context, hits);
            return {
              ok: true as const,
              value: hits
                .filter((hit) => hit.scope_id === scope)
                .map((hit) => ({
                  id: hit.id,
                  memory: hit.text,
                  score: hit.score,
                  updatedAt: hit.occurred_at,
                  provenance: hit.source,
                })),
            };
          },
        );
      } catch (error) {
        return { ok: false, error: arkbrainEventFailure(error).error };
      }
    },
    async save(request, context) {
      try {
        const notice = await write(
          request,
          context,
          memoryWriteKey(
            request.source.kind,
            context.threadId ?? "",
            request.botId,
            request.source.kind === "history"
              ? `${request.source.generation}:${memoryWriteKey(request.content)}`
              : context.operationId,
          ),
        );
        return { ok: true, value: undefined, notice };
      } catch (error) {
        return { ok: false, error: arkbrainEventFailure(error).error };
      }
    },
    async retainConversation(request, context) {
      const occurredAt = request.turns.at(-1)?.timestamp;
      if (!occurredAt) return { ok: true, value: {} };
      try {
        const notice = await write(
          {
            botId: request.botId,
            content: request.turns
              .map((turn) => `${turn.speaker ?? turn.role}: ${turn.content}`)
              .join("\n\n"),
            scope: request.scope,
            source: { kind: "history", generation: request.generation },
          },
          { ...context, threadId: request.threadId },
          memoryWriteKey("turn", request.threadId, request.runId, String(request.generation)),
          occurredAt,
        );
        return { ok: true, value: {}, notice };
      } catch (error) {
        if (error instanceof ArkbrainRequestError && error.status === 429 && error.retryAfterMs)
          throw new RetryJobLaterError(error.retryAfterMs);
        const failure = arkbrainEventFailure(error);
        return {
          ok: false,
          error: failure.error,
          ...(failure.terminal && { accountRefused: true }),
        };
      }
    },
    async purgeHistory(request, context) {
      if (connection.status !== "active")
        return { ok: false, error: "Organization memory is temporarily unavailable." };
      await runAsSystem("purge Arkbrain conversation events per author", () =>
        purgeSpaceEvents(
          db,
          secrets,
          connection,
          context.spaceId,
          request.generations.map((generation) => ({
            botId: request.botId,
            threadId: request.threadId,
            generation,
          })),
          context.signal,
        ),
      );
      return { ok: true, value: undefined };
    },
  };
}
