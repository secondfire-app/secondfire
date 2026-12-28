import type { AdapterContext } from "@secondfire/adapter-kit";
import { initialBotMemory, MEMORY_INDEX_PATH } from "@secondfire/contracts";
import type { HeldLease, Prisma } from "@secondfire/db";
import { assertLeaseHeld, newSpaceMemoryContent } from "@secondfire/db";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import type { ImportSource } from "./arkbrain-import-plan.js";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";
import { loadMemoryCredential, organizationMemorySyncTopic } from "./organization-memory.js";
import { withArkbrainPersonData } from "./secondfire-arkbrain-person-data.js";

type Transaction = Prisma.TransactionClient;

/** A document the administrator must review. It names the source, never the memory text. */
export type MemoryReviewItem = {
  kind: ImportSource["kind"];
  title: string;
  spaceId: string;
  code: string;
};

export type MemoryMigration = {
  organization_id: string;
  direction: "to_arkbrain" | "to_base";
  migration_id: string;
  phase: "running" | "stopped" | "done";
  stop_reason: string | null;
  tenant_checked: boolean;
  import_keys: string[] | null;
  restart_import: boolean;
  documents_total: number;
  documents_done: number;
  review: MemoryReviewItem[];
};

export class MemoryMigrationStop extends Error {
  constructor(
    readonly reason: string,
    readonly review: MemoryReviewItem[] = [],
  ) {
    super("The organization memory migration stopped");
  }
}

const directoryGroup = z.object({
  space_id: z.string(),
  remote_id: z.uuid(),
  scope_id: z.uuid(),
  remote_space_id: z.uuid(),
});
const directoryPerson = z.object({
  user_id: z.string(),
  remote_id: z.uuid(),
  scope_id: z.uuid(),
});

export async function readMemoryMigration(
  db: Pick<Transaction, "$queryRaw">,
  organizationId: string,
) {
  const [row] = await db.$queryRaw<MemoryMigration[]>`
    SELECT * FROM secondfire_organization_memory_migrations WHERE organization_id = ${organizationId}
  `;
  return row;
}

export async function readMemoryDirectory(
  db: Pick<Transaction, "$queryRaw">,
  organizationId: string,
) {
  const links = await db.$queryRaw<
    {
      kind: string;
      space_id: string;
      user_id: string;
      remote_id: string | null;
      scope_id: string | null;
      remote_space_id: string | null;
    }[]
  >`
    SELECT kind, space_id, user_id, remote_id, scope_id, remote_space_id
    FROM secondfire_organization_memory_links
    WHERE organization_id = ${organizationId} AND kind IN ('group', 'person')
    ORDER BY kind, space_id, user_id
  `;
  const groups = new Map<string, z.infer<typeof directoryGroup>>();
  const people = new Map<string, z.infer<typeof directoryPerson>>();
  for (const link of links) {
    if (link.kind === "group") {
      const group = directoryGroup.safeParse(link);
      if (group.success) groups.set(link.space_id, group.data);
    } else {
      const person = directoryPerson.safeParse(link);
      if (person.success) people.set(link.user_id, person.data);
    }
  }
  return { groups, people };
}

export async function adminClient(
  { prisma, secrets }: MemoryDependencies,
  connection: MemoryConnection,
  signal: AbortSignal,
) {
  const key = await loadMemoryCredential(
    prisma,
    secrets,
    connection.organization_id,
    connection.secret_id,
    signal,
  );
  // Exports carry whole histories.
  const limits = { maxResponseBytes: 64 * 1024 * 1024 };
  const client = await arkbrainClient(connection, key, signal, limits);
  const request: ArkbrainClient = async (method, path, schema, body) => {
    const person =
      method === "GET" && /^\/v1\/admin\/people\/([^/]+)\/export(?:\?|$)/.exec(path)?.[1];
    if (!person) return client(method, path, schema, body);
    return withArkbrainPersonData(prisma, connection, person, signal, async (lockedSignal) =>
      (await arkbrainClient(connection, key, lockedSignal, limits))(method, path, schema, body),
    );
  };
  return request;
}

export function transitionContext(organizationId: string, signal: AbortSignal): AdapterContext {
  return {
    organizationId,
    spaceId: "",
    userId: "",
    operationId: organizationMemorySyncTopic,
    traceId: organizationMemorySyncTopic,
    signal,
  };
}

export function lockMemorySwitch(tx: Pick<Transaction, "$queryRaw">, organizationId: string) {
  return tx.$queryRaw`SELECT 1 AS locked FROM secondfire_memory_switch_lock(${organizationId}, true)`;
}

/** Marks the transaction as the move itself: Base memory of the organization may change in it. */
export async function holdMemoryMove(tx: Pick<Transaction, "$queryRaw">, organizationId: string) {
  await lockMemorySwitch(tx, organizationId);
  await tx.$queryRaw`SELECT set_config('secondfire.memory_move', ${organizationId}, true) AS moving`;
}

export const groupExportPath = (groupId: string) => `/v1/admin/groups/${groupId}/export`;
// Ask for the person export version explicitly: its default can change between releases.
export const personExportPath = (personId: string) =>
  `/v1/admin/people/${personId}/export?version=4`;

/** Reads one export. Undefined when Arkbrain no longer has the group or person. */
export async function readExport<T>(
  client: ArkbrainClient,
  path: string,
  schema: z.ZodType<{ data: T }>,
): Promise<T | undefined> {
  try {
    return (await client("GET", path, schema)).data;
  } catch (error) {
    if (error instanceof ArkbrainRequestError && error.status === 404) return undefined;
    throw error;
  }
}

/** Content-free signals after commit: members re-read the settings, apps re-read the workspace. */
export async function signalMemoryChange(
  tx: Pick<Transaction, "$queryRaw">,
  organizationId: string,
) {
  await tx.$queryRaw`
    SELECT count(pg_notify('rakazo_events', json_build_object('topic', 'organization-changes:' || m."userId",
      'payload', '')::text))::int AS sent
    FROM member m WHERE m."organizationId" = ${organizationId} AND m.role <> 'guest'
  `;
  await tx.$queryRaw`
    SELECT count(pg_notify('rakazo_events', json_build_object('topic', 'space-changes:' || s.id,
      'payload', 'koalaWorkspace')::text))::int AS sent
    FROM spaces s WHERE s."organizationId" = ${organizationId}
  `;
}

export async function updateMigrationProgress(
  deps: MemoryDependencies,
  organizationId: string,
  lease: HeldLease,
  progress: { documents_total: number; documents_done: number },
) {
  await deps.prisma.$transaction(async (tx) => {
    await assertLeaseHeld(tx, lease);
    const updated = await tx.$executeRaw`
      UPDATE secondfire_organization_memory_migrations
      SET documents_total = ${progress.documents_total}, documents_done = ${progress.documents_done},
        updated_at = now()
      WHERE organization_id = ${organizationId} AND phase = 'running'
    `;
    // The administrator cancelled the move: stop before sending anything more.
    if (!updated) throw new MemoryMigrationStop("cancelled");
    await signalMemoryChange(tx, organizationId);
  });
}

/**
 * Brings the directory back under synchronization when Arkbrain becomes the memory again. Changes
 * made during the transition were not tracked, so every membership is reconciled.
 */
export async function activateMemoryConnection(tx: Transaction, organizationId: string) {
  await tx.$executeRaw`
    UPDATE secondfire_organization_memory_connections SET status = 'active', revision = revision + 1
    WHERE organization_id = ${organizationId}
  `;
  await tx.$executeRaw`
    UPDATE secondfire_organization_memory_links l SET pending_sync = true, access_revision = c.revision
    FROM secondfire_organization_memory_connections c
    WHERE c.organization_id = ${organizationId} AND l.organization_id = c.organization_id
      AND l.kind = 'membership'
  `;
  await tx.$queryRaw`SELECT 1 AS queued FROM secondfire_queue_memory_sync(${organizationId}, 30)`;
  await tx.$queryRaw`SELECT 1 AS sent FROM pg_notify('rakazo_events', json_build_object('topic',
    ${organizationMemorySyncTopic}::text, 'payload', ${organizationId}::text)::text)`;
}

/**
 * Bots and spaces created while memory was moving waited for Arkbrain. When memory stays in or
 * returns to Base, they get the same first note Base gives them. Run after the status is `off`.
 * Returns how many notes it wrote.
 */
export async function settleStagedSeeds(tx: Transaction, organizationId: string) {
  let seeded = 0;
  const bots = await tx.$queryRaw<
    { bot_id: string; author_id: string; name: string; space_id: string }[]
  >`
    SELECT seed.bot_id, seed.author_id, b.name, b."spaceId" AS space_id
    FROM secondfire_arkbrain_bot_seeds seed JOIN bots b ON b.id = seed.bot_id
    WHERE seed.organization_id = ${organizationId}
  `;
  for (const bot of bots) {
    const existing = await tx.memoryDocument.findFirst({
      where: { spaceId: bot.space_id, scope: "bot", botId: bot.bot_id, path: MEMORY_INDEX_PATH },
      select: { id: true },
    });
    if (existing) continue;
    seeded++;
    await tx.memoryDocument.create({
      data: {
        spaceId: bot.space_id,
        userId: bot.author_id,
        botId: bot.bot_id,
        scope: "bot",
        path: MEMORY_INDEX_PATH,
        content: initialBotMemory(bot.name),
      },
    });
  }
  await tx.$executeRaw`DELETE FROM secondfire_arkbrain_bot_seeds WHERE organization_id = ${organizationId}`;
  const spaces = await tx.$queryRaw<{ space_id: string; creator: string | null }[]>`
    SELECT seed.space_id, s."createdByUserId" AS creator
    FROM secondfire_arkbrain_space_seeds seed JOIN spaces s ON s.id = seed.space_id
    WHERE seed.organization_id = ${organizationId}
  `;
  for (const space of spaces) {
    const existing = await tx.memoryDocument.findFirst({
      where: { spaceId: space.space_id, scope: "user", botId: null, path: MEMORY_INDEX_PATH },
      select: { id: true },
    });
    if (existing) continue;
    seeded++;
    await tx.memoryDocument.create({
      data: {
        spaceId: space.space_id,
        userId: space.creator ?? "",
        scope: "user",
        path: MEMORY_INDEX_PATH,
        content: newSpaceMemoryContent,
      },
    });
  }
  await tx.$executeRaw`DELETE FROM secondfire_arkbrain_space_seeds WHERE organization_id = ${organizationId}`;
  return seeded;
}

/**
 * Stops a running move. Nothing is deleted: a move to Arkbrain leaves memory in Base and switches
 * it off; a return leaves memory in Arkbrain and makes it active again.
 */
export async function stopMemoryMigration(
  deps: MemoryDependencies,
  organizationId: string,
  stop: { reason: string; review?: MemoryReviewItem[] },
  lease?: HeldLease,
) {
  await deps.prisma.$transaction(
    async (tx) => {
      if (lease) await assertLeaseHeld(tx, lease);
      await lockMemorySwitch(tx, organizationId);
      const [migration] = await tx.$queryRaw<{ direction: MemoryMigration["direction"] }[]>`
        UPDATE secondfire_organization_memory_migrations
        SET phase = 'stopped', stop_reason = ${stop.reason},
          review = ${JSON.stringify(stop.review ?? [])}::jsonb, updated_at = now()
        WHERE organization_id = ${organizationId} AND phase = 'running'
        RETURNING direction
      `;
      if (!migration) return;
      if (migration.direction === "to_arkbrain") {
        await tx.$executeRaw`
          UPDATE secondfire_organization_memory_connections SET status = 'off'
          WHERE organization_id = ${organizationId} AND status = 'migrating'
        `;
        await settleStagedSeeds(tx, organizationId);
      } else {
        const [back] = await tx.$queryRaw<{ status: string }[]>`
          SELECT status FROM secondfire_organization_memory_connections
          WHERE organization_id = ${organizationId} FOR UPDATE
        `;
        if (back?.status === "migrating_back") await activateMemoryConnection(tx, organizationId);
      }
      await signalMemoryChange(tx, organizationId);
    },
    { timeout: 60_000 },
  );
}
