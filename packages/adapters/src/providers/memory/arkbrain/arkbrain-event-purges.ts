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

const count = z.number().int().nonnegative();
const ordinaryReceipt = z.object({ deleted: count, remaining: count });
const adminReceipt = z.object({
  events_purged: count,
  facts_purged: count,
  jobs_purged: count,
  dry_run: z.boolean(),
  remaining: count,
});
const purgePath = "/v1/events/purge";
type Filter =
  | { metadata: Record<string, string | number>; source?: string }
  | { source: string; metadata?: Record<string, string | number> };

export async function purgeEvents(
  client: ArkbrainClient,
  scopeId: string,
  metadata: Record<string, string | number>,
) {
  const request = { scope_id: scopeId, metadata };
  let deleted = 0;
  for (;;) {
    const batch = await client("POST", purgePath, ordinaryReceipt, request);
    deleted += batch.deleted;
    if (batch.remaining === 0) return { deleted, remaining: batch.remaining };
    if (!batch.deleted) throw new ArkbrainRequestError(503, 1_000, "unavailable");
  }
}

export async function purgePrivateEvents(
  client: ArkbrainClient,
  personId: string,
  scopeId: string,
  filter: Filter,
  dryRun = false,
) {
  const request = { person_id: personId, scope_id: scopeId, ...filter, dry_run: dryRun };
  const total = { events_purged: 0, facts_purged: 0, jobs_purged: 0, dry_run: dryRun };
  for (;;) {
    const batch = await client("POST", purgePath, adminReceipt, request);
    if (batch.dry_run !== dryRun) throw new ArkbrainRequestError(503, 1_000, "unavailable");
    total.events_purged += batch.events_purged;
    total.facts_purged += batch.facts_purged;
    total.jobs_purged += batch.jobs_purged;
    if (dryRun || batch.remaining === 0) return { ...total, remaining: batch.remaining };
    if (!batch.events_purged) throw new ArkbrainRequestError(503, 1_000, "unavailable");
  }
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
  const writers = await db.$queryRaw<{ secret_id: string; scope_id: string; person_id: string }[]>`
    SELECT DISTINCT p.secret_id, scope.id AS scope_id, p.remote_id AS person_id
    FROM secondfire_organization_memory_links m
    JOIN secondfire_organization_memory_connections c ON c.organization_id = m.organization_id
      AND c.tenant_id = ${connection.tenant_id}::uuid AND c.base_url = ${connection.base_url} AND c.status = 'active'
    JOIN secondfire_organization_memory_links p ON p.organization_id = m.organization_id
      AND p.space_id = '' AND p.kind = 'person' AND p.user_id = m.user_id
    JOIN secondfire_organization_memory_links g ON g.organization_id = m.organization_id
      AND g.space_id = m.space_id AND g.kind = 'group'
    CROSS JOIN LATERAL (VALUES (g.scope_id), (p.scope_id)) AS scope(id)
    WHERE m.organization_id = ${org} AND m.space_id = ${spaceId}
      AND m.kind = 'membership' AND p.secret_id IS NOT NULL AND scope.id IS NOT NULL
    ORDER BY p.secret_id, scope_id
  `;
  for (const writer of writers) {
    const key = await loadMemoryCredential(db, secrets, org, writer.secret_id, signal);
    const client = await arkbrainClient(connection, key, signal);
    for (const metadata of filters) {
      try {
        await purgeEvents(client, writer.scope_id, {
          ...metadata,
          spaceId,
          writer: memoryWriteKey("event-writer", writer.person_id),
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
    SELECT space_id, thread_id, bot_id, generation FROM secondfire_arkbrain_event_purges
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
      DELETE FROM secondfire_arkbrain_event_purges
      WHERE organization_id = ${org} AND space_id = ${row.space_id} AND thread_id = ${row.thread_id}
        AND bot_id = ${row.bot_id} AND generation = ${row.generation}
        AND EXISTS (SELECT FROM secondfire_organization_memory_connections c
          WHERE c.organization_id = ${org} AND c.status = 'active')
    `;
  }
}
