import type {
  AdapterContext,
  SecretStore,
  SemanticMemoryProvider,
  SemanticMemoryRecallRequest,
} from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import * as z from "zod";
import { arkbrainClient } from "./arkbrain-client.js";
import { organizationMemoryAgentLocation } from "./arkbrain-location.js";
import type { MemoryConnection, MemoryDatabase } from "./organization-memory.js";
import { loadMemoryCredential, organizationMemoryIdentity } from "./organization-memory.js";

const searchResults = z.array(
  z.object({
    id: z.uuid(),
    text: z.string(),
    source: z.string(),
    scope_id: z.uuid(),
    score: z.number(),
    occurred_at: z.string(),
  }),
);

type AgentAccess = { secret_id: string; scope_id: string; revision: bigint };

export function createArkbrainMemoryProvider(
  db: Pick<MemoryDatabase, "$queryRaw" | "secret">,
  secrets: Pick<SecretStore, "load">,
  connection: MemoryConnection,
): SemanticMemoryProvider {
  const org = connection.organization_id;
  async function agentAccess(context: AdapterContext): Promise<AgentAccess | undefined> {
    const location = organizationMemoryAgentLocation(context.modelLocation);
    if (context.privateMemberUserId && context.privateMemberUserId !== context.userId) return;
    const room = context.privateMemberUserId ? "private" : "shared";
    const [access] = await db.$queryRaw<AgentAccess[]>`
      SELECT a.secret_id, CASE WHEN ${room} = 'private' THEN p.scope_id ELSE g.scope_id END AS scope_id, m.access_revision AS revision
      FROM koala_organization_memory_connections c
      JOIN spaces s ON s."organizationId" = c.organization_id AND s.id = ${context.spaceId}
      JOIN koala_organization_memory_links m ON m.organization_id = c.organization_id
        AND m.space_id = s.id AND m.user_id = ${context.userId} AND m.kind = 'membership'
      JOIN koala_organization_memory_links a ON a.organization_id = m.organization_id
        AND a.space_id = m.space_id AND a.user_id = m.user_id AND a.kind = ${`${room}:${location}`}
      JOIN koala_organization_memory_links g ON g.organization_id = m.organization_id
        AND g.space_id = m.space_id AND g.user_id = '' AND g.kind = 'group'
      JOIN koala_organization_memory_links p ON p.organization_id = m.organization_id
        AND p.space_id = '' AND p.user_id = m.user_id AND p.kind = 'person'
      WHERE c.organization_id = ${org} AND c.tenant_id = ${connection.tenant_id}::uuid
        AND c.status = 'active'
        AND NOT m.pending_sync AND m.synced_role = koala_memory_role(s.id, m.user_id)
        AND a.secret_id IS NOT NULL AND (${location} = 'local' OR NOT EXISTS (
          SELECT 1 FROM koala_model_level_blocks b WHERE b.space_id = s.id AND b.level = 'pubblico'
        ))
    `;
    return access;
  }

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
      return runAsSystem("authorize Arkbrain recall for the current member and room", async () => {
        try {
          const access = await agentAccess(context);
          if (!access) return { ok: false, error: "Organization memory access is unavailable" };
          const key = await loadMemoryCredential(
            db,
            secrets,
            org,
            access.secret_id,
            context.signal,
          );
          const client = await arkbrainClient(connection, key, context.signal);
          const hits = await client("POST", "/v1/search", searchResults, {
            query: [...request.query].slice(0, 3200).join(""),
            limit: Math.min(50, Math.max(1, request.limit)),
            scope_id: access.scope_id,
            ...(request.scope === "isolated" ? { source: request.botId } : {}),
          });
          const current = await agentAccess(context);
          if (current?.revision !== access.revision || current.secret_id !== access.secret_id) {
            return { ok: false, error: "Organization memory access changed" };
          }
          return {
            ok: true,
            value: hits
              .filter((hit) => hit.scope_id === access.scope_id)
              .map((hit) => ({
                id: hit.id,
                memory: hit.text,
                score: hit.score,
                updatedAt: hit.occurred_at,
                provenance: hit.source,
              })),
          };
        } catch {
          return { ok: false, error: "Arkbrain recall is temporarily unavailable" };
        }
      });
    },
    save: async () => ({ ok: false, error: "Organization memory is read-only" }),
    // This delivery never writes events. There is no conversation history to purge.
    purgeHistory: async () => ({ ok: true, value: undefined }),
  };
}
