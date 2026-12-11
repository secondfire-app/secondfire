import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import { memoryWriteKey } from "./arkbrain-documents.js";
import type {
  MemoryConnection,
  MemoryDatabase,
  MemoryDependencies,
} from "./organization-memory.js";
import { loadMemoryCredential } from "./organization-memory.js";

export async function purgeEvents(
  client: ArkbrainClient,
  scopeId: string,
  metadata: Record<string, string | number>,
) {
  return client("POST", "/v1/events/purge", z.object({ deleted: z.number().int().nonnegative() }), {
    scope_id: scopeId,
    metadata,
  });
}
type Cleanup = {
  space_id: string;
  thread_id: string;
  bot_id: string;
  generation: number;
};

export async function purgeSpaceEvents(
  db: Pick<MemoryDatabase, "$queryRaw" | "secret">,
  secrets: Pick<MemoryDependencies["secrets"], "load">,
  connection: MemoryConnection,
  spaceId: string,
  filters: Record<string, string | number>[],
  signal: AbortSignal,
) {
  const org = connection.organization_id;
  const agents = await db.$queryRaw<{ secret_id: string; scope_id: string; person_id: string }[]>`
    SELECT a.secret_id, p.remote_id AS person_id, CASE WHEN a.kind LIKE 'private:%' THEN p.scope_id ELSE g.scope_id END AS scope_id
    FROM koala_organization_memory_links a
    JOIN koala_organization_memory_connections c ON c.organization_id = a.organization_id
      AND c.tenant_id = ${connection.tenant_id}::uuid AND c.base_url = ${connection.base_url} AND c.status = 'active'
    JOIN koala_organization_memory_links p ON p.organization_id = a.organization_id
      AND p.space_id = '' AND p.kind = 'person' AND p.user_id = a.user_id
    JOIN koala_organization_memory_links g ON g.organization_id = a.organization_id
      AND g.space_id = a.space_id AND g.kind = 'group'
    WHERE a.organization_id = ${org} AND a.space_id = ${spaceId}
      AND (a.kind LIKE 'shared:%' OR a.kind LIKE 'private:%') AND a.secret_id IS NOT NULL
    ORDER BY a.user_id, a.kind
  `;
  for (const agent of agents) {
    const key = await loadMemoryCredential(db, secrets, org, agent.secret_id, signal);
    const client = await arkbrainClient(connection, key, signal);
    for (const metadata of filters) {
      try {
        await purgeEvents(client, agent.scope_id, {
          ...metadata,
          spaceId,
          writer: memoryWriteKey("event-writer", agent.person_id),
        });
      } catch (error) {
        // Revoked keys or scopes no longer authorize this author to delete anything.
        if (
          !(
            error instanceof ArkbrainRequestError &&
            (error.status === 401 ||
              error.status === 403 ||
              (error.status === 404 && error.code === "not_found"))
          )
        )
          throw error;
      }
    }
  }
}

export async function drainArkbrainEventPurges(
  { prisma, secrets }: MemoryDependencies,
  connection: MemoryConnection,
  signal: AbortSignal,
) {
  const org = connection.organization_id;
  const pending = await prisma.$queryRaw<Cleanup[]>`
    SELECT space_id, thread_id, bot_id, generation FROM koala_arkbrain_event_purges
    WHERE organization_id = ${org} ORDER BY space_id, thread_id, bot_id, generation
  `;
  for (const row of pending) {
    const filters = row.thread_id
      ? Array.from({ length: row.generation + 1 }, (_, generation) => ({
          threadId: row.thread_id,
          generation,
        }))
      : [{ botId: row.bot_id }];
    await purgeSpaceEvents(prisma, secrets, connection, row.space_id, filters, signal);
    await prisma.$executeRaw`
      DELETE FROM koala_arkbrain_event_purges
      WHERE organization_id = ${org} AND space_id = ${row.space_id} AND thread_id = ${row.thread_id}
        AND bot_id = ${row.bot_id} AND generation = ${row.generation}
        AND EXISTS (SELECT FROM koala_organization_memory_connections c
          WHERE c.organization_id = ${org} AND c.status = 'active')
    `;
  }
}
