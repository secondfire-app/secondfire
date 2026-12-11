import { isDeepStrictEqual } from "node:util";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { HeldLease } from "@rakazo/db";
import { assertLeaseHeld, LeaseHeldError, runAsSystem, withLease } from "@rakazo/db";
import { pilotEnabled } from "@rakazo/koala-pilot/runtime";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import { seedOrganizationBotMemory } from "./arkbrain-bot-seeds.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import {
  agentGrants,
  arkbrainAgent,
  arkbrainGroup,
  arkbrainPerson,
  arkbrainUpdated,
  deleteDirectoryRecord,
} from "./arkbrain-directory.js";
import { drainArkbrainEventPurges } from "./arkbrain-event-purges.js";
import {
  eraseArkbrainPerson,
  purgeDepartingMemberMemory,
  reissueHumanKey,
  seedOrganizationSpaces,
} from "./arkbrain-lifecycle.js";
import {
  organizationMemoryAgentLocation,
  reservedMemoryRecallEnabled,
} from "./arkbrain-location.js";
import { runMemoryMigration } from "./arkbrain-memory-migration.js";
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
  applied_state: unknown;
};
type DirectorySpace = { id: string; paused: boolean; blocked: boolean };
type DirectoryPerson = { id: string; active: boolean; guest: boolean };
type DirectoryMember = { space_id: string; user_id: string; role: MemoryRole | null };

const locations: readonly ModelLocation[] = reservedMemoryRecallEnabled
  ? ["external", "local"]
  : [organizationMemoryAgentLocation()];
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
      FROM space_members m
      JOIN spaces s ON s.id = m."spaceId" AND s."organizationId" = m."organizationId"
      JOIN member o ON o."organizationId" = m."organizationId" AND o."userId" = m."userId"
      WHERE m."organizationId" = ${org}
        AND (o.role <> 'guest' OR NOT s."isDefault")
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
  const membersBySpace = new Map<string, DirectoryMember[]>();
  for (const member of members) {
    const spaceMembers = membersBySpace.get(member.space_id);
    if (spaceMembers) spaceMembers.push(member);
    else membersBySpace.set(member.space_id, [member]);
  }
  const inactivePeople = new Set(people.filter(({ active }) => !active).map(({ id }) => id));
  const get = (space: string, user: string, kind: string) =>
    directory.get(linkKey(space, user, kind));

  async function save(
    input: Pick<DirectoryLink, "space_id" | "user_id" | "kind"> & Partial<DirectoryLink>,
    credential?: string,
  ) {
    const {
      space_id,
      user_id,
      kind,
      remote_id,
      scope_id,
      remote_space_id,
      synced_role,
      applied_state,
    } = input;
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
          (organization_id, space_id, user_id, kind, remote_id, scope_id, remote_space_id, secret_id, synced_role, applied_state)
        VALUES (${org}, ${space_id}, ${user_id}, ${kind}, ${remote_id ?? null}::uuid,
          ${scope_id ?? null}::uuid, ${remote_space_id ?? null}::uuid, ${secretId ?? null}, ${synced_role ?? null}, ${JSON.stringify(applied_state ?? null)}::jsonb)
        ON CONFLICT (organization_id, space_id, user_id, kind) DO UPDATE SET
          synced_role = excluded.synced_role, applied_state = excluded.applied_state, pending_sync = true
        RETURNING *
      `;
      if (!row) throw new Error("Missing Arkbrain directory link");
      return row;
    });
    directory.set(linkKey(space_id, user_id, kind), link);
    return link;
  }

  async function rememberPatch(link: DirectoryLink, state: object | null) {
    await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      await tx.$executeRaw`UPDATE koala_organization_memory_links
        SET applied_state = ${JSON.stringify(state)}::jsonb
        WHERE organization_id = ${org} AND space_id = ${link.space_id}
          AND user_id = ${link.user_id} AND kind = ${link.kind}`;
    });
    link.applied_state = state;
  }

  async function patch(link: DirectoryLink, collection: string, state: object) {
    if (isDeepStrictEqual(link.applied_state, state)) return;
    // A lost response can leave the remote state changed, even if Koala later reverts its change.
    if (link.applied_state != null) await rememberPatch(link, null);
    await client("PATCH", `${admin}/${collection}/${link.remote_id}`, arkbrainUpdated, state);
    await rememberPatch(link, state);
  }

  for (const person of people) {
    const { id, active, guest } = person;
    const previous = get("", id, "person");
    const state = { active, clearance: guest ? 0 : 3 };
    if (previous?.remote_id) {
      await patch(previous, "people", state);
      if (active && !previous.secret_id)
        previous.secret_id = await reissueHumanKey(deps, org, previous, client, lease);
    } else {
      const row = await client("POST", `${admin}/people`, arkbrainPerson, { label: id, ...state });
      await save(
        {
          space_id: "",
          user_id: id,
          kind: "person",
          remote_id: row.id,
          scope_id: row.scope_id,
          applied_state: state,
        },
        row.key,
      );
    }
    kept.add(linkKey("", id, "person"));
  }

  if (!get("", "", "chat-channel")) {
    const channel = await client("POST", `${admin}/channels`, z.object({ id: z.uuid() }), {
      kind: "app_chat",
      label: "Koala Team",
    });
    await save({ space_id: "", user_id: "", kind: "chat-channel", remote_id: channel.id });
  }
  kept.add(linkKey("", "", "chat-channel"));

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
              applied_state: { paused: true },
            });
          })();
    kept.add(linkKey(space.id, "", "group"));
    if (space.paused) await patch(group, "groups", { paused: true });
    for (const member of membersBySpace.get(space.id) ?? []) {
      const { user_id } = member;
      const person = get("", user_id, "person");
      if (!person?.remote_id || !person.scope_id || !group.scope_id) continue;
      const previousMembership = get(space.id, user_id, "membership");
      const suspended = space.paused || inactivePeople.has(user_id);
      const role = member.role ?? (suspended ? previousMembership?.synced_role : null);
      if (!role) continue;
      const membershipState = { role };
      if (
        previousMembership?.synced_role !== role ||
        !isDeepStrictEqual(previousMembership?.applied_state, membershipState)
      ) {
        const membership = { space_id: space.id, user_id, kind: "membership" };
        if (previousMembership?.applied_state != null)
          await rememberPatch(previousMembership, null);
        await client(
          "PUT",
          `${admin}/groups/${group.remote_id}/members/${person.remote_id}`,
          arkbrainUpdated,
          membershipState,
        );
        await save({ ...membership, synced_role: role, applied_state: membershipState });
      }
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
          // Pausing a group blocks its shared scope. Its agents can otherwise still read private memory.
          if (space.paused) {
            grants.read_scope_ids = [];
            grants.propose_scope_ids = [];
            grants.write_scope_ids = [];
          }
          let agent = get(space.id, user_id, kind);
          if (!agent?.remote_id) {
            // An unrecorded create response can leave a remote agent behind. With no grants it
            // cannot read anything, and its key never reaches another caller.
            const row = await client("POST", `${admin}/agents`, arkbrainAgent, {
              person_id: person.remote_id,
            });
            agent = await save({ space_id: space.id, user_id, kind, remote_id: row.id }, row.key);
          }
          await patch(agent, "agents", grants);
          kept.add(linkKey(space.id, user_id, kind));
        }
      }
    }
  }

  // Revoke agents before memberships and groups, including the private scope when a member leaves.
  const removed = links.filter(
    (link) => !kept.has(linkKey(link.space_id, link.user_id, link.kind)),
  );
  const departedPeople = new Set(
    removed.filter(({ kind }) => kind === "person").map((link) => link.user_id),
  );
  for (const link of removed.filter(({ kind }) => kind === "person")) {
    await eraseArkbrainPerson(client, link.remote_id);
  }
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
      if (person?.remote_id && !departedPeople.has(link.user_id)) {
        // Group-private exceptions stop being visible even to their author after revocation.
        if (group?.remote_id && kept.has(linkKey(link.space_id, "", "group")))
          await purgeDepartingMemberMemory(
            deps,
            connection,
            person,
            link.space_id,
            group.scope_id,
            lease.signal,
          );
        if (link.applied_state != null) await rememberPatch(link, null);
        if (group?.remote_id) {
          await deleteDirectoryRecord(
            client,
            `${admin}/groups/${group.remote_id}/members/${person.remote_id}`,
          );
        }
        // Keep the link as a cleanup record until a human key is available.
        if (!person.secret_id) continue;
        await purgeDepartingMemberMemory(
          deps,
          connection,
          person,
          link.space_id,
          person.scope_id,
          lease.signal,
        );
      }
    }
    if (link.kind === "group")
      await deleteDirectoryRecord(client, `${admin}/groups/${link.remote_id}`);
    await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      await tx.$executeRaw`DELETE FROM koala_organization_memory_links
        WHERE organization_id = ${org} AND space_id = ${link.space_id} AND user_id = ${link.user_id} AND kind = ${link.kind}`;
      if (link.secret_id) await tx.secret.delete({ where: { id: link.secret_id } });
    });
  }
  for (const space of spaces.filter(({ paused }) => !paused)) {
    const group = get(space.id, "", "group");
    if (group) await patch(group, "groups", { paused: false });
  }
}

async function hasReadyMembershipCleanup(prisma: MemoryDependencies["prisma"], org: string) {
  // A revoked membership can still need personal cleanup after its revision settles.
  const [row] = await prisma.$queryRaw<{ ready: boolean }[]>`
    SELECT EXISTS (
      SELECT FROM koala_organization_memory_links m
      JOIN koala_organization_memory_links p ON p.organization_id = m.organization_id
        AND p.user_id = m.user_id AND p.kind = 'person' AND p.space_id = ''
      WHERE m.organization_id = ${org} AND m.kind = 'membership'
        AND m.applied_state = 'null'::jsonb AND p.secret_id IS NOT NULL
    ) AS ready
  `;
  return row?.ready;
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
          const moving =
            connection?.status === "migrating" || connection?.status === "migrating_back";
          if (!connection || (connection.status !== "active" && !moving)) return;
          if (connection.retry_after) {
            const [backoff] = await deps.prisma.$queryRaw<{ waiting: boolean }[]>`
              SELECT retry_after > statement_timestamp() AS waiting
              FROM koala_organization_memory_connections WHERE organization_id = ${organizationId}
            `;
            if (backoff?.waiting) return;
          }
          try {
            if (moving) {
              if (await runMemoryMigration(deps, connection, lease, reconcile)) continue;
              return;
            }
            await drainArkbrainEventPurges(deps, connection, lease.signal);
            if (
              connection.revision !== connection.synced_revision ||
              (await hasReadyMembershipCleanup(deps.prisma, organizationId))
            )
              await reconcile(deps, connection, lease);
          } catch (error) {
            if (!(error instanceof ArkbrainRequestError) || !error.retryAfterMs) throw error;
            const delaySeconds = error.retryAfterMs / 1000;
            await deps.prisma.$transaction(async (tx) => {
              await assertLeaseHeld(tx, lease);
              await tx.$executeRaw`
                UPDATE koala_organization_memory_connections
                SET retry_after = statement_timestamp() + make_interval(secs => ${delaySeconds})
                WHERE organization_id = ${organizationId}
              `;
              await tx.$queryRaw`SELECT 1 AS queued FROM koala_queue_memory_sync(${organizationId}, 0)`;
            });
            return;
          }
          const settled = await deps.prisma.$transaction(async (tx) => {
            await assertLeaseHeld(tx, lease);
            const n = await tx.$executeRaw`
            UPDATE koala_organization_memory_connections SET synced_revision = revision, retry_after = NULL
            WHERE organization_id = ${organizationId} AND status = 'active' AND revision = ${connection.revision}
          `;
            if (!n) return false;
            await tx.$executeRaw`UPDATE koala_organization_memory_links SET pending_sync = false
            WHERE organization_id = ${organizationId} AND pending_sync`;
            return true;
          });
          if (settled) {
            await seedOrganizationSpaces(deps, connection, lease.signal);
            await seedOrganizationBotMemory(deps, connection, lease.signal);
            await deps.prisma.$transaction(async (tx) => {
              await assertLeaseHeld(tx, lease);
              const current = await tx.$queryRaw<unknown[]>`
                SELECT 1 FROM koala_organization_memory_connections WHERE organization_id = ${organizationId}
                  AND revision = synced_revision FOR UPDATE
              `;
              if (!current.length) return;
              const [row] = await tx.$queryRaw<{ pending: boolean }[]>`
                SELECT (EXISTS (SELECT FROM koala_arkbrain_bot_seeds WHERE organization_id = ${organizationId})
                  OR EXISTS (SELECT FROM koala_arkbrain_space_seeds WHERE organization_id = ${organizationId})
                  OR EXISTS (SELECT FROM koala_arkbrain_event_purges WHERE organization_id = ${organizationId})) AS pending
              `;
              if (!row?.pending)
                await tx.$queryRaw`SELECT 1 AS removed FROM graphile_worker.remove_job(${organizationMemoryLease(organizationId)})`;
            });
            return;
          }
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
        WHERE (status IN ('migrating', 'migrating_back') AND EXISTS (
          SELECT FROM koala_organization_memory_migrations m
          WHERE m.organization_id = koala_organization_memory_connections.organization_id AND m.phase = 'running'
        )) OR status = 'active' AND (revision <> synced_revision OR EXISTS (
          SELECT FROM koala_arkbrain_bot_seeds seed WHERE seed.organization_id = koala_organization_memory_connections.organization_id
        ) OR EXISTS (
          SELECT FROM koala_arkbrain_space_seeds seed WHERE seed.organization_id = koala_organization_memory_connections.organization_id
        ) OR EXISTS (
          SELECT FROM koala_arkbrain_event_purges purge WHERE purge.organization_id = koala_organization_memory_connections.organization_id
        ))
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
