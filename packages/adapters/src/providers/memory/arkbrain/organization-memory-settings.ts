import type { AdapterContext } from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import {
  assertLeaseHeld,
  lockOrganizationMembers,
  organizationRole,
  runAsSystem,
  withLease,
} from "@rakazo/db";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";
import {
  arkbrainClient,
  arkbrainKey,
  arkbrainTenant,
  classifyArkbrainEndpoint,
} from "./arkbrain-client.js";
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
  | { action: "disable" | "enable" | "rotate" };

async function ownerOrganization(db: MemoryDatabase, actor: Actor) {
  const [owner] = await db.$queryRaw<{ id: string; role: string }[]>`
    SELECT m."organizationId" AS id, m.role FROM member m JOIN spaces s ON s."organizationId" = m."organizationId"
    WHERE s.id = ${actor.spaceId} AND m."userId" = ${actor.userId}
      AND koala_memory_role(s.id, m."userId") IS NOT NULL
  `;
  if (!owner || organizationRole(owner.role) !== "owner")
    throw new ClientError("FORBIDDEN", "Only the organization owner can manage Arkbrain.");
  return owner.id;
}

export async function organizationMemorySettings(deps: MemoryDependencies, actor: Actor) {
  return runAsSystem("read Arkbrain settings for the organization owner", async () => {
    const org = await ownerOrganization(deps.prisma, actor);
    const connection = await readMemoryConnection(deps.prisma, org);
    return {
      enabled: connection?.status === "active",
      baseUrl: connection?.base_url ?? null,
    };
  });
}

export async function changeOrganizationMemory(
  deps: MemoryDependencies,
  actor: Actor,
  action: OrganizationMemoryAction,
) {
  const { prisma, secrets } = deps;
  return runAsSystem("change the organization memory connection as owner", async () => {
    const org = await ownerOrganization(prisma, actor);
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
          await tx.$executeRaw`UPDATE koala_organization_memory_connections SET secret_id = ${secretId}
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
      let tenant: { tenant_id: string; enclave_allowed: boolean } | undefined;
      if (action.action !== "disable") {
        if (current && endpoint.base_url !== current.base_url)
          throw new ClientError("CONFLICT", "Use the existing Arkbrain address.");
        const key =
          action.action === "connect"
            ? action.key
            : await loadMemoryCredential(prisma, secrets, org, current!.secret_id, lease.signal);
        const client = await arkbrainClient(endpoint, key, lease.signal);
        tenant = await client("GET", "/v1/admin/tenant", arkbrainTenant);
        if (current && current.tenant_id !== tenant.tenant_id)
          throw new ClientError("CONFLICT", "Use a key for the connected Arkbrain tenant.");
      }
      await prisma.$transaction(async (tx) => {
        await assertLeaseHeld(tx, lease);
        await lockOrganizationMembers(tx, org);
        await ownerOrganization(tx, actor);
        if (action.action === "disable") {
          await tx.$executeRaw`UPDATE koala_organization_memory_connections SET status = 'off'
            WHERE organization_id = ${org}`;
          return;
        }
        if (!tenant) throw new Error("Missing Arkbrain tenant");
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
        await tx.$executeRaw`
          INSERT INTO koala_organization_memory_connections
            (organization_id, provider, base_url, tenant_id, secret_id, status, settings, revision)
          VALUES (${org}, 'arkbrain', ${endpoint.base_url}, ${tenant.tenant_id}::uuid, ${secretId}, 'active',
            ${JSON.stringify(settings)}::jsonb, 1)
          ON CONFLICT (organization_id) DO UPDATE SET secret_id = excluded.secret_id, status = 'active',
            settings = excluded.settings, revision = koala_organization_memory_connections.revision + 1
        `;
        if (current && secretId !== current.secret_id)
          await tx.secret.delete({ where: { id: current.secret_id } });
        await tx.$executeRaw`
          UPDATE koala_organization_memory_links l SET pending_sync = true, access_revision = c.revision
          FROM koala_organization_memory_connections c
          WHERE c.organization_id = ${org} AND l.organization_id = c.organization_id AND l.kind = 'membership'
        `;
        await tx.$queryRaw`SELECT 1 AS queued FROM koala_queue_memory_sync(${org}, 30)`;
      });
      // Queueing is transactional. The listener starts the immediate attempt after the lease is released.
    }).then(async () => {
      if (action.action !== "connect" && action.action !== "enable") return;
      await prisma.$queryRaw`SELECT 1 AS sent FROM pg_notify('rakazo_events',
        json_build_object('topic', ${organizationMemorySyncTopic}::text, 'payload', ${org}::text)::text)`;
    });
  });
}

export async function organizationMemoryVisible(prisma: MemoryDatabase, actor: Actor) {
  if (!pilotEnabled() || !prisma.$queryRaw) return false;
  const [row] = await runAsSystem(
    "read organization memory visibility for a Space member",
    () =>
      prisma.$queryRaw<{ enabled: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM spaces s
        JOIN koala_organization_memory_connections c ON c.organization_id = s."organizationId"
        WHERE s.id = ${actor.spaceId} AND c.status = 'active'
          AND koala_memory_role(s.id, ${actor.userId}) IN ('manager', 'member')
      ) AS enabled
    `,
  );
  return row?.enabled === true;
}
