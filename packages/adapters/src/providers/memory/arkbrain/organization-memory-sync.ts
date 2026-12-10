import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { HeldLease } from "@rakazo/db";
import { assertLeaseHeld, LeaseHeldError, runAsSystem, withLease } from "@rakazo/db";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import { arkbrainClient } from "./arkbrain-client.js";
import {
  agentGrants,
  arkbrainAgent,
  arkbrainGroup,
  arkbrainPerson,
  arkbrainUpdated,
  deleteDirectoryRecord,
} from "./arkbrain-directory.js";
import type {
  MemoryConnection,
  MemoryDependencies,
  MemoryRole,
  ModelLocation,
} from "./organization-memory.js";
import {
  loadMemoryCredential,
  organizationMemoryLease,
  organizationMemorySyncTopic,
  readMemoryConnection,
  saveMemoryCredential,
} from "./organization-memory.js";

type DirectoryLink = {
  space_id: string;
  user_id: string;
  kind: string;
  remote_id: string | null;
  scope_id: string | null;
  remote_space_id: string | null;
  secret_id: string | null;
  synced_role: MemoryRole | null;
};
type DirectorySpace = { id: string; paused: boolean; blocked: boolean };
type DirectoryPerson = { id: string; active: boolean; guest: boolean };
type DirectoryMember = { space_id: string; user_id: string; role: MemoryRole | null };

const locations: readonly ModelLocation[] = ["external", "local", "enclave"];
const job = z.object({ organizationId: z.string().min(1) });
const admin = "/v1/admin";

async function reconcile(deps: MemoryDependencies, connection: MemoryConnection, lease: HeldLease) {
  const { prisma, secrets } = deps;
  const org = connection.organization_id;
  const key = await loadMemoryCredential(prisma, secrets, org, connection.secret_id, lease.signal);
  const client = await arkbrainClient(connection, key, lease.signal);

  const [spaces, people, members, links] = await Promise.all([
    prisma.$queryRaw<DirectorySpace[]>`
      SELECT s.id, (s."pausedAt" IS NOT NULL OR s."deletingAt" IS NOT NULL) AS paused,
        EXISTS (SELECT 1 FROM koala_model_level_blocks b WHERE b.space_id = s.id) AS blocked
      FROM spaces s WHERE s."organizationId" = ${org} ORDER BY s.id
    `,
    prisma.$queryRaw<DirectoryPerson[]>`
      SELECT u.id, u."deactivatedAt" IS NULL AS active, m.role = 'guest' AS guest
      FROM "user" u JOIN member m ON m."userId" = u.id
      WHERE m."organizationId" = ${org} ORDER BY u.id
    `,
    prisma.$queryRaw<DirectoryMember[]>`
      SELECT m."spaceId" AS space_id, m."userId" AS user_id,
        koala_memory_role(m."spaceId", m."userId") AS role
      FROM space_members m WHERE m."organizationId" = ${org}
    `,
    prisma.$queryRaw<DirectoryLink[]>`
      SELECT * FROM koala_organization_memory_links WHERE organization_id = ${org}
    `,
  ]);
  const linkKey = (space: string, user: string, kind: string) =>
    JSON.stringify([space, user, kind]);
  const directory = new Map(
    links.map((link) => [linkKey(link.space_id, link.user_id, link.kind), link]),
  );
  const kept = new Set<string>();
  const get = (space: string, user: string, kind: string) =>
    directory.get(linkKey(space, user, kind));

  async function save(
    input: Pick<DirectoryLink, "space_id" | "user_id" | "kind"> & Partial<DirectoryLink>,
    credential?: string,
  ) {
    const { space_id, user_id, kind, remote_id, scope_id, remote_space_id, synced_role } = input;
    const link = await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      const secretId = credential
        ? await saveMemoryCredential(tx, secrets, org, credential, {
            operationId: organizationMemorySyncTopic,
            traceId: organizationMemorySyncTopic,
            spaceId: space_id,
            userId: user_id,
            organizationId: org,
            signal: lease.signal,
          })
        : undefined;
      const [row] = await tx.$queryRaw<DirectoryLink[]>`
        INSERT INTO koala_organization_memory_links
          (organization_id, space_id, user_id, kind, remote_id, scope_id, remote_space_id, secret_id, synced_role)
        VALUES (${org}, ${space_id}, ${user_id}, ${kind}, ${remote_id ?? null}::uuid,
          ${scope_id ?? null}::uuid, ${remote_space_id ?? null}::uuid, ${secretId ?? null}, ${synced_role ?? null})
        ON CONFLICT (organization_id, space_id, user_id, kind) DO UPDATE SET
          synced_role = excluded.synced_role, pending_sync = true
        RETURNING *
      `;
      if (!row) throw new Error("Missing Arkbrain directory link");
      return row;
    });
    directory.set(linkKey(space_id, user_id, kind), link);
    return link;
  }

  for (const person of people) {
    const { id, active, guest } = person;
    const previous = get("", id, "person");
    const state = { active, clearance: guest ? 0 : 3 };
    if (previous?.remote_id) {
      await client("PATCH", `${admin}/people/${previous.remote_id}`, arkbrainUpdated, state);
    } else {
      const row = await client("POST", `${admin}/people`, arkbrainPerson, { label: id, ...state });
      await save({
        space_id: "",
        user_id: id,
        kind: "person",
        remote_id: row.id,
        scope_id: row.scope_id,
      });
    }
    kept.add(linkKey("", id, "person"));
  }

  for (const space of spaces) {
    const previous = get(space.id, "", "group");
    const group =
      previous?.remote_id && previous.scope_id
        ? previous
        : await (async () => {
            const row = await client("POST", `${admin}/groups`, arkbrainGroup, {
              label: space.id,
              paused: true,
            });
            return save({
              space_id: space.id,
              user_id: "",
              kind: "group",
              remote_id: row.id,
              scope_id: row.scope_id,
              remote_space_id: row.space_id,
            });
          })();
    kept.add(linkKey(space.id, "", "group"));
    if (space.paused) {
      await client("PATCH", `${admin}/groups/${group.remote_id}`, arkbrainUpdated, {
        paused: true,
      });
    }
    for (const member of members) {
      if (member.space_id !== space.id) continue;
      const { user_id, role } = member;
      const person = get("", user_id, "person");
      if (!person?.remote_id || !person.scope_id || !group.scope_id) continue;
      if (!role) continue;
      await client(
        "PUT",
        `${admin}/groups/${group.remote_id}/members/${person.remote_id}`,
        arkbrainUpdated,
        { role },
      );
      await save({ space_id: space.id, user_id, kind: "membership", synced_role: role });
      kept.add(linkKey(space.id, user_id, "membership"));
      for (const location of locations) {
        if (location === "enclave" && !connection.settings.enclave_allowed) continue;
        for (const room of role === "guest" ? ["shared"] : ["shared", "private"]) {
          const kind = `${room}:${location}`;
          const grants = agentGrants(
            location,
            space.blocked,
            group.scope_id,
            room === "private" ? person.scope_id : undefined,
          );
          let agent = get(space.id, user_id, kind);
          if (!agent?.remote_id) {
            // An unrecorded create response can leave a remote agent behind. With no grants it
            // cannot read anything, and its key never reaches another caller.
            const row = await client("POST", `${admin}/agents`, arkbrainAgent, {
              person_id: person.remote_id,
            });
            agent = await save({ space_id: space.id, user_id, kind, remote_id: row.id }, row.key);
          }
          await client("PATCH", `${admin}/agents/${agent.remote_id}`, arkbrainUpdated, grants);
          kept.add(linkKey(space.id, user_id, kind));
        }
      }
    }
  }

  // Revoke agents before memberships and groups, including the private scope when a member leaves.
  const removed = links.filter(
    (link) => !kept.has(linkKey(link.space_id, link.user_id, link.kind)),
  );
  for (const link of removed.filter(({ kind }) => kind.includes(":"))) {
    await deleteDirectoryRecord(client, `${admin}/agents/${link.remote_id}`);
    await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      await tx.$executeRaw`DELETE FROM koala_organization_memory_links
        WHERE organization_id = ${org} AND space_id = ${link.space_id} AND user_id = ${link.user_id} AND kind = ${link.kind}`;
      if (link.secret_id) await tx.secret.delete({ where: { id: link.secret_id } });
    });
  }
  for (const link of removed.filter(({ kind }) => !kind.includes(":"))) {
    if (link.kind === "membership") {
      const group = get(link.space_id, "", "group");
      const person = get("", link.user_id, "person");
      if (group?.remote_id && person?.remote_id)
        await deleteDirectoryRecord(
          client,
          `${admin}/groups/${group.remote_id}/members/${person.remote_id}`,
        );
    }
    if (link.kind === "group")
      await deleteDirectoryRecord(client, `${admin}/groups/${link.remote_id}`);
    if (link.kind === "person") {
      await client("PATCH", `${admin}/people/${link.remote_id}`, arkbrainUpdated, {
        active: false,
      });
      continue;
    }
    await prisma.$executeRaw`DELETE FROM koala_organization_memory_links
      WHERE organization_id = ${org} AND space_id = ${link.space_id} AND user_id = ${link.user_id} AND kind = ${link.kind}`;
  }
  for (const space of spaces.filter(({ paused }) => !paused)) {
    await client(
      "PATCH",
      `${admin}/groups/${get(space.id, "", "group")?.remote_id}`,
      arkbrainUpdated,
      { paused: false },
    );
  }
}

export async function syncOrganizationMemory(deps: MemoryDependencies, organizationId: string) {
  return runAsSystem("synchronize the organization memory directory", () =>
    withLease(
      deps.prisma,
      organizationMemoryLease(organizationId),
      { ttlMs: 30_000 },
      async (lease) => {
        // Keep reconciling committed changes that arrived during this attempt before releasing it.
        for (;;) {
          const connection = await readMemoryConnection(deps.prisma, organizationId);
          if (connection?.status !== "active" || connection.revision === connection.synced_revision)
            return;
          await reconcile(deps, connection, lease);
          const settled = await deps.prisma.$transaction(async (tx) => {
            await assertLeaseHeld(tx, lease);
            const n = await tx.$executeRaw`
            UPDATE koala_organization_memory_connections SET synced_revision = revision
            WHERE organization_id = ${organizationId} AND status = 'active' AND revision = ${connection.revision}
          `;
            if (!n) return false;
            await tx.$executeRaw`UPDATE koala_organization_memory_links SET pending_sync = false
            WHERE organization_id = ${organizationId} AND pending_sync`;
            await tx.$queryRaw`SELECT 1 AS removed FROM graphile_worker.remove_job(${organizationMemoryLease(organizationId)})`;
            return true;
          });
          if (settled) return;
        }
      },
    ),
  );
}

export async function startOrganizationMemorySync(
  deps: MemoryDependencies,
  realtime: RealtimeFanout,
) {
  if (!pilotEnabled()) return;
  const start = (organizationId: string) => {
    void syncOrganizationMemory(deps, organizationId).catch(async (error: unknown) => {
      if (error instanceof LeaseHeldError) return;
      getLogger().warn("Organization memory synchronization failed");
      await runAsSystem(
        "retry organization memory synchronization",
        () =>
          deps.prisma
            .$queryRaw`SELECT 1 AS queued FROM koala_queue_memory_sync(${organizationId}, 0)`,
      ).catch(() => getLogger().warn("Organization memory backup could not be moved forward"));
    });
  };
  await realtime.subscribe(organizationMemorySyncTopic, (organizationId) => {
    if (organizationId) {
      start(organizationId);
      return;
    }
    void runAsSystem("resume pending organization memory synchronization", async () => {
      const pending = await deps.prisma.$queryRaw<{ organization_id: string }[]>`
        SELECT organization_id FROM koala_organization_memory_connections
        WHERE status = 'active' AND revision <> synced_revision
      `;
      for (const row of pending) start(row.organization_id);
    }).catch(() =>
      getLogger().warn("Pending organization memory synchronization could not be read"),
    );
  });
}

export function organizationMemorySyncJob(deps: MemoryDependencies) {
  return (payload: unknown) => syncOrganizationMemory(deps, job.parse(payload).organizationId);
}
