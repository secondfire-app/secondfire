import type { AdapterContext } from "@secondfire/adapter-kit";
import { ClientError } from "@secondfire/core";
import {
  assertLeaseHeld,
  JsonObject,
  lockOrganizationMembers,
  organizationRole,
  readJsonColumn,
  runAsSystem,
  withLease,
} from "@secondfire/db";
import {
  arkbrainClient,
  arkbrainKey,
  arkbrainTenant,
  classifyArkbrainEndpoint,
} from "./arkbrain-client.js";
import { retiredDirectories } from "./arkbrain-memory-migration.js";
import { disconnectCold, restoreMemoryArchive } from "./arkbrain-memory-return.js";
import type { MemoryMigration, MemoryReviewItem } from "./arkbrain-memory-transition.js";
import { readMemoryMigration, stopMemoryMigration } from "./arkbrain-memory-transition.js";
import type { MemoryDatabase, MemoryDependencies } from "./organization-memory.js";
import {
  loadMemoryCredential,
  organizationMemoryLease,
  organizationMemorySyncTopic,
  readMemoryConnection,
  saveMemoryCredential,
} from "./organization-memory.js";

type Actor = { spaceId: string; userId: string };
type OrganizationMemoryAction =
  | { action: "connect"; baseUrl: string; key: string }
  | { action: "disconnect"; confirm: "disconnect" }
  | { action: "cancel" | "restore" }
  | { action: "enable" | "return" | "rotate" };

export async function ownerOrganization(db: MemoryDatabase, actor: Actor) {
  const [owner] = await db.$queryRaw<{ id: string; role: string }[]>`
    SELECT m."organizationId" AS id, m.role FROM member m JOIN spaces s ON s."organizationId" = m."organizationId"
    WHERE s.id = ${actor.spaceId} AND m."userId" = ${actor.userId}
      AND secondfire_memory_role(s.id, m."userId") IS NOT NULL
  `;
  if (!owner || organizationRole(owner.role) !== "owner")
    throw new ClientError("FORBIDDEN", "Only the organization owner can manage Arkbrain.");
  return owner.id;
}

async function migrationView(db: MemoryDatabase, migration: MemoryMigration | undefined) {
  if (!migration) return null;
  const review: MemoryReviewItem[] = migration.review ?? [];
  const spaceIds = [...new Set(review.map(({ spaceId }) => spaceId))];
  const spaces = spaceIds.length
    ? await db.space.findMany({ where: { id: { in: spaceIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(spaces.map(({ id, name }) => [id, name]));
  return {
    direction: migration.direction,
    phase: migration.phase,
    reason: migration.stop_reason,
    total: migration.documents_total,
    done: migration.documents_done,
    review: review.map(({ kind, title, spaceId, code }) => ({
      kind,
      title,
      space: names.get(spaceId) ?? null,
      code,
    })),
  };
}

export async function organizationMemorySettings(deps: MemoryDependencies, actor: Actor) {
  return runAsSystem("read Arkbrain settings for the organization owner", async () => {
    const org = await ownerOrganization(deps.prisma, actor);
    const connection = await readMemoryConnection(deps.prisma, org);
    const settings = readJsonColumn(
      JsonObject,
      connection?.settings ?? {},
      { table: "secondfire_organization_memory_connections", column: "settings", id: org },
      { fallback: {} },
    );
    return {
      enabled: connection?.status === "active",
      status: connection?.status ?? "off",
      baseUrl: connection?.base_url ?? null,
      syncDelayed: connection?.status === "active" && connection.retry_after !== null,
      migration: await migrationView(deps.prisma, await readMemoryMigration(deps.prisma, org)),
      restore:
        connection?.status === "off" && settings.restore_offered === true && !!settings.archive,
    };
  });
}

async function startMove(
  tx: MemoryDatabase,
  organizationId: string,
  direction: MemoryMigration["direction"],
  sameTenant = true,
) {
  await tx.$queryRaw`SELECT 1 AS locked FROM secondfire_memory_switch_lock(${organizationId}, true)`;
  const [previous] = await tx.$queryRaw<{ retry: boolean }[]>`
    SELECT direction = 'to_arkbrain' AND phase = 'stopped' AND (tenant_checked OR restart_import) AS retry
    FROM secondfire_organization_memory_migrations WHERE organization_id = ${organizationId}
  `;
  const retry = direction === "to_arkbrain" && sameTenant && previous?.retry === true;
  await tx.$executeRaw`
    INSERT INTO secondfire_organization_memory_migrations AS m
      (organization_id, direction, migration_id, phase, tenant_checked, documents_total, documents_done, review)
    VALUES (${organizationId}, ${direction}, gen_random_uuid(), 'running', false, 0, 0, '[]'::jsonb)
    ON CONFLICT (organization_id) DO UPDATE SET direction = excluded.direction,
      migration_id = CASE WHEN ${retry} THEN m.migration_id ELSE excluded.migration_id END,
      import_keys = CASE WHEN ${retry} THEN m.import_keys ELSE NULL END,
      restart_import = ${retry}, tenant_checked = false, phase = 'running', stop_reason = NULL,
      documents_total = 0, documents_done = 0, review = '[]'::jsonb, updated_at = now()
  `;
  await tx.$executeRaw`
    UPDATE secondfire_organization_memory_connections
    SET status = ${direction === "to_arkbrain" ? "migrating" : "migrating_back"},
      revision = revision + 1, retry_after = NULL
    WHERE organization_id = ${organizationId}
  `;
  await tx.$queryRaw`SELECT 1 AS queued FROM secondfire_queue_memory_sync(${organizationId}, 30)`;
}

/** Changes that must work while a move holds the synchronization lease. */
async function changeDuringMove(
  deps: MemoryDependencies,
  actor: Actor,
  org: string,
  action: Extract<OrganizationMemoryAction, { action: "cancel" | "restore" | "disconnect" }>,
) {
  const { prisma } = deps;
  if (action.action === "cancel") {
    const migration = await readMemoryMigration(prisma, org);
    if (migration?.phase !== "running")
      throw new ClientError("CONFLICT", "No memory move is running.");
    await stopMemoryMigration(deps, org, { reason: "cancelled" });
    return;
  }
  if (action.action === "disconnect") {
    if (action.confirm !== "disconnect")
      throw new ClientError("BAD_REQUEST", "Confirm the cold disconnection.");
    await prisma.$transaction(
      async (tx) => {
        await lockOrganizationMembers(tx, org);
        await ownerOrganization(tx, actor);
        if (!(await readMemoryConnection(tx, org)))
          throw new ClientError("NOT_FOUND", "Connect Arkbrain first.");
        await disconnectCold(tx, org);
      },
      { timeout: 60_000 },
    );
    return;
  }
  const restored = await restoreMemoryArchive(deps, org);
  if (!restored) throw new ClientError("CONFLICT", "There is no memory archive to restore.");
  if (!restored.restored)
    throw new ClientError("CONFLICT", "Secondfire memory is not empty. Nothing was restored.");
  return { skipped: restored.skipped };
}

export async function changeOrganizationMemory(
  deps: MemoryDependencies,
  actor: Actor,
  action: OrganizationMemoryAction,
) {
  const { prisma, secrets } = deps;
  return runAsSystem("change the organization memory connection as owner", async () => {
    const org = await ownerOrganization(prisma, actor);
    if (action.action === "cancel" || action.action === "disconnect" || action.action === "restore")
      return changeDuringMove(deps, actor, org, action);
    return withLease(prisma, organizationMemoryLease(org), { ttlMs: 30_000 }, async (lease) => {
      const current = await readMemoryConnection(prisma, org);
      const context: AdapterContext = {
        ...actor,
        organizationId: org,
        operationId: "organization-memory",
        traceId: "organization-memory",
        signal: lease.signal,
      };
      if (action.action !== "connect" && !current)
        throw new ClientError("NOT_FOUND", "Connect Arkbrain first.");
      if (current?.status === "migrating" || current?.status === "migrating_back")
        throw new ClientError("CONFLICT", "The organization is moving its memory.");
      if (action.action === "return") {
        if (current?.status !== "active")
          throw new ClientError("CONFLICT", "Secondfire memory is not in Arkbrain.");
        await prisma.$transaction(async (tx) => {
          await assertLeaseHeld(tx, lease);
          await lockOrganizationMembers(tx, org);
          await ownerOrganization(tx, actor);
          await startMove(tx, org, "to_base");
        });
        return;
      }
      if (
        (action.action === "connect" || action.action === "enable") &&
        current?.status === "active"
      )
        throw new ClientError("CONFLICT", "Secondfire memory is already in Arkbrain.");

      if (action.action === "rotate" && current) {
        const key = await loadMemoryCredential(
          prisma,
          secrets,
          org,
          current.secret_id,
          lease.signal,
        );
        const client = await arkbrainClient(current, key, lease.signal);
        // An earlier attempt may already have saved the pending key without confirming it.
        await client("GET", "/v1/admin/tenant", arkbrainTenant);
        const rotated = await client("POST", "/v1/admin/rotate-key", arkbrainKey);
        await prisma.$transaction(async (tx) => {
          await assertLeaseHeld(tx, lease);
          const secretId = await saveMemoryCredential(tx, secrets, org, rotated.key, context);
          await tx.$executeRaw`UPDATE secondfire_organization_memory_connections SET secret_id = ${secretId}
            WHERE organization_id = ${org}`;
          await tx.secret.delete({ where: { id: current.secret_id } });
        });
        const verify = await arkbrainClient(current, rotated.key, lease.signal);
        await verify("GET", "/v1/admin/tenant", arkbrainTenant);
        return;
      }

      const endpoint =
        action.action === "connect" ? await classifyArkbrainEndpoint(action.baseUrl) : current;
      if (!endpoint) throw new ClientError("NOT_FOUND", "Connect Arkbrain first.");
      const key =
        action.action === "connect"
          ? action.key
          : await loadMemoryCredential(prisma, secrets, org, current!.secret_id, lease.signal);
      const client = await arkbrainClient(endpoint, key, lease.signal);
      const tenant = await client("GET", "/v1/admin/tenant", arkbrainTenant);
      // A switched-off organization may move to another Arkbrain; links of the old tenant mean nothing there.
      const moved =
        !!current &&
        (current.base_url !== endpoint.base_url || current.tenant_id !== tenant.tenant_id);
      await prisma.$transaction(async (tx) => {
        await assertLeaseHeld(tx, lease);
        await lockOrganizationMembers(tx, org);
        await ownerOrganization(tx, actor);
        const [queue] = await tx.$queryRaw<{ ready: boolean }[]>`
          SELECT to_regnamespace('graphile_worker') IS NOT NULL AS ready
        `;
        if (!queue?.ready)
          throw new ClientError("CONFLICT", "Organization memory recovery is unavailable.");
        const secretId =
          action.action === "connect"
            ? await saveMemoryCredential(tx, secrets, org, action.key, context)
            : current!.secret_id;
        const settings = { ...endpoint.settings, enclave_allowed: tenant.enclave_allowed };
        if (moved && current) {
          // The old tenant keeps its memory. Its records are remembered, so coming back to it is checked.
          const left = await tx.$queryRaw<{ kind: string; remote_id: string }[]>`
            SELECT kind, remote_id::text FROM secondfire_organization_memory_links
            WHERE organization_id = ${org} AND kind IN ('group', 'person') AND remote_id IS NOT NULL
          `;
          const old = { base_url: current.base_url, tenant_id: current.tenant_id };
          const records = {
            ...old,
            groups: left.flatMap((link) => (link.kind === "group" ? link.remote_id : [])),
            people: left.flatMap((link) => (link.kind === "person" ? link.remote_id : [])),
          };
          const retired = [
            ...retiredDirectories(current.settings).filter(
              (entry) => entry.base_url !== old.base_url || entry.tenant_id !== old.tenant_id,
            ),
            ...(left.length ? [records] : []),
          ];
          await tx.$executeRaw`
            UPDATE secondfire_organization_memory_connections
            SET settings = settings || jsonb_build_object('retired_directories', ${JSON.stringify(retired)}::jsonb)
            WHERE organization_id = ${org}
          `;
          const stale = await tx.$queryRaw<{ secret_id: string | null }[]>`
            DELETE FROM secondfire_organization_memory_links WHERE organization_id = ${org} RETURNING secret_id
          `;
          const ids = stale.flatMap(({ secret_id }) => secret_id ?? []);
          if (ids.length) await tx.secret.deleteMany({ where: { id: { in: ids } } });
          await tx.$executeRaw`DELETE FROM secondfire_arkbrain_event_purges WHERE organization_id = ${org}`;
        }
        // Memory starts moving at once: the job imports Base into Arkbrain, then switches to active.
        await tx.$executeRaw`
          INSERT INTO secondfire_organization_memory_connections
            (organization_id, provider, base_url, tenant_id, secret_id, status, settings, revision)
          VALUES (${org}, 'arkbrain', ${endpoint.base_url}, ${tenant.tenant_id}::uuid, ${secretId}, 'off',
            ${JSON.stringify(settings)}::jsonb, 1)
          ON CONFLICT (organization_id) DO UPDATE SET base_url = excluded.base_url,
            tenant_id = excluded.tenant_id, secret_id = excluded.secret_id,
            settings = secondfire_organization_memory_connections.settings || excluded.settings
        `;
        if (current && secretId !== current.secret_id)
          await tx.secret.delete({ where: { id: current.secret_id } });
        await startMove(tx, org, "to_arkbrain", !moved);
      });
      // Queueing is transactional. The listener starts the immediate attempt after the lease is released.
    }).then(async () => {
      if (action.action === "rotate") return;
      await prisma.$queryRaw`SELECT 1 AS sent FROM pg_notify('rakazo_events',
        json_build_object('topic', ${organizationMemorySyncTopic}::text, 'payload', ${org}::text)::text)`;
    });
  });
}

export { organizationMemoryPageVisible as organizationMemoryVisible } from "@secondfire/secondfire/memory/arkbrain-secondfire-memory";
