import type {
  AdapterContext,
  SecretStore,
  SemanticMemoryProvider,
  SemanticMemoryRecallRequest,
} from "@rakazo/adapter-kit";
import { markRestrictedMemory } from "@rakazo/koala-pilot/memory/restricted-memory";
import * as z from "zod";
import { withArkbrainAccess } from "./arkbrain-access.js";
import { arkbrainSensitivity } from "./arkbrain-documents.js";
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
        readOnly: true,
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
      } catch {
        return { ok: false, error: "Arkbrain recall is temporarily unavailable" };
      }
    },
    save: async () => ({ ok: false, error: "Organization memory is read-only" }),
    // This delivery never writes events. There is no conversation history to purge.
    purgeHistory: async () => ({ ok: true, value: undefined }),
  };
}
