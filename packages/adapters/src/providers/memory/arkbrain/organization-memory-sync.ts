import { isDeepStrictEqual } from "node:util";
import type { RealtimeFanout } from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import type { HeldLease } from "@secondfire/db";
import { assertLeaseHeld, LeaseHeldError, Prisma, runAsSystem, withLease } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { pilotEnabled } from "@secondfire/secondfire/runtime";
import * as z from "zod";
import { lockArkbrainMemberWrites } from "./arkbrain-access.js";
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
  ArkbrainCleanupIncomplete,
  eraseArkbrainPerson,
  purgeDepartingMemberMemory,
  reissueHumanKey,
  seedOrganizationSpaces,
} from "./arkbrain-lifecycle.js";
import { reservedMemoryRecallEnabled } from "./arkbrain-location.js";
import { runMemoryMigration } from "./arkbrain-memory-migration.js";
import { signalMemoryChange } from "./arkbrain-memory-transition.js";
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
import { withArkbrainPersonData } from "./secondfire-arkbrain-person-data.js";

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
  ? ["external", "local", "enclave"]
  : ["external"];
const job = z.object({ organizationId: z.string().min(1) });
const admin = "/v1/admin";

async function reconcile(deps: MemoryDependencies, connection: MemoryConnection, lease: HeldLease) {
  const { prisma, secrets } = deps;
  const org = connection.organization_id;
  const key = await loadMemoryCredential(prisma, secrets, org, connection.secret_id, lease.signal);
  const client = await arkbrainClient(connection, key, lease.signal, {
    maxResponseBytes: 64 * 1024 * 1024,
  });

  const [spaces, people, members, links] = await Promise.all([
    prisma.$queryRaw<DirectorySpace[]>`
      SELECT s.id, (s."pausedAt" IS NOT NULL OR s."deletingAt" IS NOT NULL) AS paused,
        EXISTS (SELECT 1 FROM secondfire_model_level_blocks b WHERE b.space_id = s.id) AS blocked
      FROM spaces s WHERE s."organizationId" = ${org} ORDER BY s.id
    `,
    prisma.$queryRaw<DirectoryPerson[]>`
      SELECT u.id, u."deactivatedAt" IS NULL AS active, m.role = 'guest' AS guest
      FROM "user" u JOIN member m ON m."userId" = u.id
      WHERE m."organizationId" = ${org} ORDER BY u.id
    `,
    prisma.$queryRaw<DirectoryMember[]>`
      SELECT m."spaceId" AS space_id, m."userId" AS user_id,
        secondfire_memory_role(m."spaceId", m."userId") AS role
      FROM space_members m
      JOIN spaces s ON s.id = m."spaceId" AND s."organizationId" = m."organizationId"
      JOIN member o ON o."organizationId" = m."organizationId" AND o."userId" = m."userId"
      WHERE m."organizationId" = ${org}
        AND (o.role <> 'guest' OR NOT s."isDefault")
    `,
    prisma.$queryRaw<DirectoryLink[]>`
      SELECT * FROM secondfire_organization_memory_links WHERE organization_id = ${org}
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
        INSERT INTO secondfire_organization_memory_links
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
      await tx.$executeRaw`UPDATE secondfire_organization_memory_links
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

  async function removeLink(link: DirectoryLink) {
    await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      await tx.$executeRaw`DELETE FROM secondfire_organization_memory_links
        WHERE organization_id = ${org} AND space_id = ${link.space_id} AND user_id = ${link.user_id} AND kind = ${link.kind}`;
      if (link.secret_id) await tx.secret.delete({ where: { id: link.secret_id } });
    });
    directory.delete(linkKey(link.space_id, link.user_id, link.kind));
  }

  async function revokeAgent(link: DirectoryLink, credential = client) {
    await deleteDirectoryRecord(credential, `${admin}/agents/${link.remote_id}`);
    await removeLink(link);
  }

  for (const person of people) {
    const { id, active, guest } = person;
    const previous = get("", id, "person");
    const state = { active, clearance: guest ? 0 : 3 };
    if (previous?.remote_id) {
      await patch(previous, "people", state);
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
      label: "Secondfire",
    });
    await save({ space_id: "", user_id: "", kind: "chat-channel", remote_id: channel.id });
  }
  kept.add(linkKey("", "", "chat-channel"));

  const exiting = new Set<string>();
  if (connection.status === "active") {
    const currentSpaces = new Map(spaces.map((space) => [space.id, space]));
    const exitState = z.object({
      exiting: z.literal(true),
      purged: z.boolean(),
      adminPurged: z.boolean(),
    });
    for (const link of links) {
      if (link.kind !== "membership") continue;
      const { space_id, user_id } = link;
      const space = currentSpaces.get(space_id);
      const group = get(space_id, "", "group");
      const person = get("", user_id, "person");
      if (
        !space ||
        !group?.remote_id ||
        !group.scope_id ||
        !person?.remote_id ||
        !person.scope_id ||
        !kept.has(linkKey("", user_id, "person"))
      )
        continue;
      const member = membersBySpace.get(space_id)?.find((row) => row.user_id === user_id);
      const stage = exitState.safeParse(link.applied_state).data;
      if (member && (member.role || space.paused || inactivePeople.has(user_id))) continue;
      const membershipKey = linkKey(space_id, user_id, "membership");
      if (!stage) await rememberPatch(link, { exiting: true, purged: false, adminPurged: false });
      const { remote_id: personId } = person;
      const { scope_id: groupScope } = group;
      const timeout = 300_000;
      const signal = deadlineSignal(timeout - 10_000, lease.signal);
      const left = await prisma.$transaction(
        async (tx) => {
          await lockArkbrainMemberWrites(tx, org, space_id, user_id);
          const [membership] = await tx.$queryRaw<{ present: boolean }[]>`
          SELECT EXISTS (
            SELECT FROM space_members m
            JOIN spaces s ON s.id = m."spaceId" AND s."organizationId" = m."organizationId"
            JOIN member o ON o."organizationId" = m."organizationId" AND o."userId" = m."userId"
            WHERE m."organizationId" = ${org} AND m."spaceId" = ${space_id} AND m."userId" = ${user_id}
              AND (o.role <> 'guest' OR NOT s."isDefault")
          ) AS present
        `;
          if (membership?.present) return false;
          exiting.add(membershipKey);

          // A re-add waits on the same lock. Abort remote work before the transaction can expire.
          signal.throwIfAborted();
          const exitClient = await arkbrainClient(connection, key, signal, {
            maxResponseBytes: 64 * 1024 * 1024,
          });
          for (const agent of directory.values()) {
            if (
              agent.space_id === space_id &&
              agent.user_id === user_id &&
              agent.kind.includes(":")
            )
              await revokeAgent(agent, exitClient);
          }
          if (!stage?.purged || !stage.adminPurged) {
            await purgeDepartingMemberMemory(
              deps,
              connection,
              exitClient,
              {
                secret_id: space.paused || inactivePeople.has(user_id) ? null : person.secret_id,
                remote_id: personId,
                scope_id: person.scope_id!,
              },
              space_id,
              { id: group.remote_id!, scope: groupScope, space: group.remote_space_id },
              signal,
            );
            await rememberPatch(link, { exiting: true, purged: true, adminPurged: true });
          }
          await deleteDirectoryRecord(
            exitClient,
            `${admin}/groups/${group.remote_id}/members/${person.remote_id}`,
          );
          await removeLink(link);
          return true;
        },
        { timeout },
      );
      if (left) exiting.delete(membershipKey);
      else kept.add(membershipKey);
    }
  }

  for (const { id, active } of people) {
    const person = get("", id, "person");
    if (active && person?.remote_id && !person.secret_id)
      person.secret_id = await reissueHumanKey(deps, org, person, client, lease);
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
              applied_state: { paused: true },
            });
          })();
    kept.add(linkKey(space.id, "", "group"));
    if (space.paused) await patch(group, "groups", { paused: true });
    for (const member of membersBySpace.get(space.id) ?? []) {
      const { user_id } = member;
      if (exiting.has(linkKey(space.id, user_id, "membership"))) continue;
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

  for (const space of spaces.filter(({ paused }) => !paused)) {
    const group = get(space.id, "", "group");
    if (group) await patch(group, "groups", { paused: false });
  }

  const removed = [...directory.values()].filter(
    (link) => !kept.has(linkKey(link.space_id, link.user_id, link.kind)),
  );
  if (connection.status !== "active") {
    // Drop stale local links without erasing remote directories. An independent writer can
    // have added content after the tenant check.
    const retiredGroups = new Set<string>();
    const retiredPeople = new Set<string>();
    for (const link of removed) {
      if (link.kind === "group") {
        await patch(link, "groups", { paused: true });
        retiredGroups.add(link.space_id);
      } else if (link.kind === "person") {
        await patch(link, "people", { active: false });
        retiredPeople.add(link.user_id);
      }
    }
    for (const link of removed)
      if (retiredGroups.has(link.space_id) || retiredPeople.has(link.user_id))
        await removeLink(link);
    return;
  }
  for (const link of removed.filter(({ kind }) => kind === "person")) {
    if (link.remote_id)
      await withArkbrainPersonData(
        prisma,
        connection,
        link.remote_id,
        lease.signal,
        async (lockedSignal) =>
          eraseArkbrainPerson(await arkbrainClient(connection, key, lockedSignal), link.remote_id),
      );
  }
  for (const link of removed.filter(({ kind }) => kind.includes(":"))) await revokeAgent(link);
  for (const link of removed.filter(({ kind }) => !kind.includes(":"))) {
    if (link.kind === "group")
      await deleteDirectoryRecord(client, `${admin}/groups/${link.remote_id}`);
    await removeLink(link);
  }
}

async function hasPendingMembershipExit(prisma: MemoryDependencies["prisma"], org: string) {
  const [row] = await prisma.$queryRaw<{ pending: boolean }[]>`
    SELECT EXISTS (SELECT FROM secondfire_organization_memory_links WHERE organization_id = ${org}
      AND kind = 'membership' AND applied_state @> '{"exiting":true}'::jsonb) AS pending
  `;
  return row?.pending;
}

const missingEnclaveAgents = Prisma.sql`
  ${reservedMemoryRecallEnabled} AND c.settings->>'enclave_allowed' = 'true' AND EXISTS (
    SELECT FROM secondfire_organization_memory_links a
    WHERE a.organization_id = c.organization_id AND a.kind IN ('shared:external', 'private:external')
      AND NOT EXISTS (
        SELECT FROM secondfire_organization_memory_links e
        WHERE e.organization_id = a.organization_id AND e.space_id = a.space_id AND e.user_id = a.user_id
          AND e.kind = replace(a.kind, ':external', ':enclave') AND e.applied_state IS NOT NULL
      )
  )
`;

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
              FROM secondfire_organization_memory_connections WHERE organization_id = ${organizationId}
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
              (await hasPendingMembershipExit(deps.prisma, organizationId)) ||
              (connection.settings.enclave_allowed &&
                (
                  await deps.prisma.$queryRaw<unknown[]>`
                  SELECT 1 FROM secondfire_organization_memory_connections c
                  WHERE c.organization_id = ${organizationId} AND (${missingEnclaveAgents})
                `
                ).length > 0)
            )
              await reconcile(deps, connection, lease);
            const settled = await deps.prisma.$transaction(async (tx) => {
              await assertLeaseHeld(tx, lease);
              const n = await tx.$executeRaw`
            UPDATE secondfire_organization_memory_connections SET synced_revision = revision
            WHERE organization_id = ${organizationId} AND status = 'active' AND revision = ${connection.revision}
          `;
              if (!n) return false;
              await tx.$executeRaw`UPDATE secondfire_organization_memory_links SET pending_sync = false
            WHERE organization_id = ${organizationId} AND pending_sync`;
              return true;
            });
            if (settled) {
              await seedOrganizationSpaces(deps, connection, lease.signal);
              await seedOrganizationBotMemory(deps, connection, lease.signal);
              await deps.prisma.$transaction(async (tx) => {
                await assertLeaseHeld(tx, lease);
                const current = await tx.$queryRaw<unknown[]>`
                SELECT 1 FROM secondfire_organization_memory_connections WHERE organization_id = ${organizationId}
                  AND revision = synced_revision FOR UPDATE
              `;
                if (!current.length) return;
                const [row] = await tx.$queryRaw<{ pending: boolean }[]>`
                SELECT (EXISTS (SELECT FROM secondfire_arkbrain_bot_seeds WHERE organization_id = ${organizationId})
                  OR EXISTS (SELECT FROM secondfire_arkbrain_space_seeds WHERE organization_id = ${organizationId})
                  OR EXISTS (SELECT FROM secondfire_arkbrain_event_purges WHERE organization_id = ${organizationId})) AS pending
              `;
                const cleared = await tx.$executeRaw`
                UPDATE secondfire_organization_memory_connections SET retry_after = NULL
                WHERE organization_id = ${organizationId} AND retry_after IS NOT NULL
              `;
                if (cleared) await signalMemoryChange(tx, organizationId);
                if (!row?.pending)
                  await tx.$queryRaw`SELECT 1 AS removed FROM graphile_worker.remove_job(${organizationMemoryLease(organizationId)})`;
              });
              return;
            }
          } catch (error) {
            const delay =
              error instanceof ArkbrainCleanupIncomplete ||
              (error instanceof ArkbrainRequestError &&
                (error.status === 401 || error.status === 404))
                ? 60
                : error instanceof ArkbrainRequestError && error.retryAfterMs
                  ? error.retryAfterMs / 1000
                  : undefined;
            if (delay === undefined) throw error;
            await deps.prisma.$transaction(async (tx) => {
              await assertLeaseHeld(tx, lease);
              await tx.$executeRaw`
                UPDATE secondfire_organization_memory_connections
                SET retry_after = statement_timestamp() + make_interval(secs => ${delay})
                WHERE organization_id = ${organizationId}
              `;
              await tx.$queryRaw`SELECT 1 AS queued FROM secondfire_queue_memory_sync(${organizationId}, 0)`;
              if (!connection.retry_after) await signalMemoryChange(tx, organizationId);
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
  // The database emits both topics in the same transaction. Share the in-flight
  // attempt here; the lease and durable job cover other processes and later writes.
  const running = new Set<string>();
  const start = (organizationId: string) => {
    if (running.has(organizationId)) return;
    running.add(organizationId);
    void syncOrganizationMemory(deps, organizationId)
      .catch(async (error: unknown) => {
        if (error instanceof LeaseHeldError) return;
        getLogger().warn("Organization memory synchronization failed");
        await runAsSystem(
          "retry organization memory synchronization",
          () =>
            deps.prisma
              .$queryRaw`SELECT 1 AS queued FROM secondfire_queue_memory_sync(${organizationId}, 30)`,
        ).catch(() => getLogger().warn("Organization memory backup could not be moved forward"));
      })
      .finally(() => running.delete(organizationId));
  };
  const receive = (organizationId: string) => {
    if (organizationId) {
      start(organizationId);
      return;
    }
    void runAsSystem("resume pending organization memory synchronization", async () => {
      const pending = await deps.prisma.$queryRaw<{ organization_id: string }[]>`
        SELECT organization_id FROM secondfire_organization_memory_connections c
        WHERE (status IN ('migrating', 'migrating_back') AND EXISTS (
          SELECT FROM secondfire_organization_memory_migrations m
          WHERE m.organization_id = c.organization_id AND m.phase = 'running'
        )) OR status = 'active' AND (revision <> synced_revision OR (${missingEnclaveAgents}) OR EXISTS (
          SELECT FROM secondfire_arkbrain_bot_seeds seed WHERE seed.organization_id = c.organization_id
        ) OR EXISTS (
          SELECT FROM secondfire_arkbrain_space_seeds seed WHERE seed.organization_id = c.organization_id
        ) OR EXISTS (
          SELECT FROM secondfire_arkbrain_event_purges purge WHERE purge.organization_id = c.organization_id
        ))
      `;
      for (const row of pending) start(row.organization_id);
    }).catch(() =>
      getLogger().warn("Pending organization memory synchronization could not be read"),
    );
  };
  await realtime.subscribe(organizationMemorySyncTopic, receive);
  // compat-shim(after v0.40.0): accept the previous topic through the cutover.
  await realtime.subscribe("koala.memory.sync", receive);
}

export function organizationMemorySyncJob(deps: MemoryDependencies) {
  return (payload: unknown) => syncOrganizationMemory(deps, job.parse(payload).organizationId);
}
