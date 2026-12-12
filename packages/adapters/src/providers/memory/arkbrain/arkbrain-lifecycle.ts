import { ClientError } from "@rakazo/core";
import type { HeldLease } from "@rakazo/db";
import { assertLeaseHeld, newSpaceMemoryContent, runAsSystem } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import { deleteDirectoryRecord } from "./arkbrain-directory.js";
import {
  markPrivateDocument,
  memoryWriteKey,
  privateSpaceMetadata,
  readDocument,
} from "./arkbrain-documents.js";
import { purgeEvents } from "./arkbrain-event-purges.js";
import { personExportPath, readExport } from "./arkbrain-memory-transition.js";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";
import {
  loadMemoryCredential,
  organizationMemorySyncTopic,
  saveMemoryCredential,
  spaceMemoryConnection,
} from "./organization-memory.js";

export async function reissueHumanKey(
  { prisma, secrets }: MemoryDependencies,
  org: string,
  person: { user_id: string; remote_id: string | null },
  client: ArkbrainClient,
  lease: HeldLease,
) {
  const claimed = await prisma.$transaction(async (tx) => {
    await assertLeaseHeld(tx, lease);
    // An ambiguous response may already have revoked the old key. Never send a second request.
    return tx.$executeRaw`
      UPDATE koala_organization_memory_links SET human_key_reissue_started = true
      WHERE organization_id = ${org} AND space_id = '' AND user_id = ${person.user_id}
        AND kind = 'person' AND secret_id IS NULL AND NOT human_key_reissue_started
    `;
  });
  if (!claimed) return null;
  try {
    const issued = await client(
      "POST",
      `/v1/admin/people/${person.remote_id}/keys`,
      z.object({ person_id: z.literal(person.remote_id), key: z.string().min(1) }),
    );
    return await prisma.$transaction(async (tx) => {
      await assertLeaseHeld(tx, lease);
      const secretId = await saveMemoryCredential(tx, secrets, org, issued.key, {
        organizationId: org,
        userId: person.user_id,
        spaceId: "",
        operationId: organizationMemorySyncTopic,
        traceId: organizationMemorySyncTopic,
        signal: lease.signal,
      });
      const saved = await tx.$executeRaw`
        UPDATE koala_organization_memory_links SET secret_id = ${secretId}
        WHERE organization_id = ${org} AND space_id = '' AND user_id = ${person.user_id}
          AND kind = 'person' AND secret_id IS NULL
      `;
      if (!saved) throw new Error("Missing Arkbrain person link for the reissued key");
      return secretId;
    });
  } catch {
    getLogger().warn("Arkbrain human key reissue could not be completed");
    return null;
  }
}

export async function seedOrganizationSpaces(
  { prisma, secrets }: MemoryDependencies,
  connection: MemoryConnection,
  signal: AbortSignal,
) {
  const org = connection.organization_id;
  const rows = await prisma.$queryRaw<
    {
      space_id: string;
      created_at: Date;
      group_id: string;
      scope_id: string;
      remote_space_id: string;
    }[]
  >`
    SELECT seed.space_id, seed.created_at, g.remote_id AS group_id, g.scope_id, g.remote_space_id
    FROM koala_arkbrain_space_seeds seed JOIN koala_organization_memory_links g
      ON g.organization_id = seed.organization_id AND g.space_id = seed.space_id AND g.kind = 'group'
    WHERE seed.organization_id = ${org}
    ORDER BY seed.space_id
  `;
  if (!rows.length) return;
  const client = await arkbrainClient(
    connection,
    await loadMemoryCredential(prisma, secrets, org, connection.secret_id, signal),
    signal,
  );
  for (const row of rows) {
    const importKey = memoryWriteKey("initial-space-memory", row.space_id);
    await client(
      "POST",
      "/v1/admin/import",
      z.object({
        documents: z.array(z.object({ import_key: z.literal(importKey), id: z.uuid() })).length(1),
      }),
      {
        documents: [
          {
            import_key: importKey,
            scope_id: row.scope_id,
            group_id: row.group_id,
            space_id: row.remote_space_id,
            path: "MEMORY.md",
            title: "MEMORY.md",
            audience: "team",
            editable_by: "members",
            sensitivity: 1,
            sensitivity_ceiling: 1,
            labels: ["koala-note", "koala-note-scope:user"],
            metadata: { scope: "user", spaceId: row.space_id },
            revisions: [
              {
                person_id: null,
                created_at: row.created_at.toISOString(),
                body: newSpaceMemoryContent,
              },
            ],
          },
        ],
      },
    );
    await prisma.$executeRaw`DELETE FROM koala_arkbrain_space_seeds WHERE space_id = ${row.space_id}`;
  }
}

const privateMemoryExport = z.object({
  data: z.object({
    documents: z.array(z.object({ id: z.uuid(), audience: z.string() })),
    document_revisions: z.array(
      z.object({
        document_id: z.uuid(),
        metadata: z.record(z.string(), z.unknown()).default({}),
      }),
    ),
    events: z.array(
      z.object({
        id: z.uuid(),
        scope_id: z.uuid(),
        space_id: z.uuid().nullable(),
        author_id: z.uuid().nullable(),
        audience: z.string(),
        metadata: z.record(z.string(), z.unknown()).default({}),
      }),
    ),
  }),
});

export async function purgeDepartingMemberMemory(
  { prisma, secrets }: MemoryDependencies,
  connection: MemoryConnection,
  admin: ArkbrainClient,
  person: { secret_id: string; remote_id: string },
  spaceId: string,
  groupScope: string,
  remoteSpaceId: string | null,
  signal: AbortSignal,
) {
  const org = connection.organization_id;
  // The person key must still have membership and write access when the event purge runs.
  const key = await loadMemoryCredential(prisma, secrets, org, person.secret_id, signal);
  const human = await arkbrainClient(connection, key, signal, {
    maxResponseBytes: 64 * 1024 * 1024,
  });
  const exported = await readExport(admin, personExportPath(person.remote_id), privateMemoryExport);
  if (!exported) throw new Error("Missing Arkbrain person during space cleanup");
  await purgeDepartingMemberEvents(
    human,
    exported.events,
    person.remote_id,
    spaceId,
    groupScope,
    remoteSpaceId,
  );

  const marker = privateSpaceMetadata(spaceId);
  const ownDocuments = new Set(
    exported.documents.filter(({ audience }) => audience === "person").map(({ id }) => id),
  );
  const legacy = new Set(
    exported.document_revisions
      .filter(
        ({ document_id, metadata }) =>
          ownDocuments.has(document_id) &&
          metadata.spaceId === spaceId &&
          metadata.koala_space_id === undefined,
      )
      .map(({ document_id }) => document_id),
  );
  for (const id of legacy) {
    const head = await readDocument(human, id);
    if (!head) throw new Error("Arkbrain could not mark a private document before departure");
    if (head.metadata.spaceId !== spaceId || head.metadata.koala_space_id !== undefined) continue;
    await markPrivateDocument(human, head, spaceId);
  }
  await admin("POST", "/v1/documents/purge", z.object({}), {
    person_id: person.remote_id,
    metadata: marker,
  });
}

async function purgeDepartingMemberEvents(
  human: ArkbrainClient,
  events: z.infer<typeof privateMemoryExport>["data"]["events"],
  personId: string,
  spaceId: string,
  groupScope: string,
  remoteSpaceId: string | null,
) {
  let marked = 0;
  for (const event of events) {
    if (event.author_id !== personId || event.audience !== "person") continue;
    if (
      event.metadata.koala_space_id !== undefined
        ? event.metadata.koala_space_id !== spaceId
        : event.metadata.spaceId !== spaceId &&
          (remoteSpaceId === null || event.space_id !== remoteSpaceId)
    )
      continue;
    if (
      event.scope_id === groupScope &&
      event.metadata.koala_space_id === spaceId &&
      event.metadata.koala_visibility === "private"
    ) {
      marked++;
      continue;
    }
    await human("DELETE", `/v1/events/${event.id}`, z.object({ deleted: z.literal(true) }));
  }
  const { deleted } = await purgeEvents(human, groupScope, privateSpaceMetadata(spaceId));
  if (deleted < marked)
    throw new Error("Arkbrain could not purge all private events before departure");
}

const counts = z.record(z.string(), z.number().int().nonnegative());
export async function eraseArkbrainPerson(client: ArkbrainClient, personId: string | null) {
  if (!personId) return;
  try {
    return await client(
      "DELETE",
      `/v1/admin/people/${personId}?preserve_shared=true`,
      z.object({
        at: z.string(),
        removed: counts,
        preserved: counts,
      }),
    );
  } catch (error) {
    if (
      !(error instanceof ArkbrainRequestError && error.status === 404 && error.code === "not_found")
    )
      throw error;
  }
}

function deletionError(error: unknown): never {
  if (error instanceof ArkbrainRequestError && error.code === "group_is_write_boundary") {
    throw new ClientError(
      "CONFLICT",
      "This space controls where Arkbrain can write. Change the write boundary before deleting it.",
      "MEMORY_GROUP_WRITE_BOUNDARY",
    );
  }
  throw new ClientError(
    "SERVICE_UNAVAILABLE",
    "Organization memory deletion could not be completed. Try again.",
    "MEMORY_DELETION_UNAVAILABLE",
  );
}

type DeletionDependencies = {
  prisma: MemoryDependencies["prisma"];
  secrets?: Partial<Pick<MemoryDependencies["secrets"], "load">>;
};

async function deletionClient(
  { prisma, secrets }: DeletionDependencies,
  connection: MemoryConnection,
  signal: AbortSignal,
) {
  if (!secrets?.load || connection.status !== "active")
    throw new Error("Arkbrain deletion credentials unavailable");
  const key = await loadMemoryCredential(
    prisma,
    { load: secrets.load.bind(secrets) },
    connection.organization_id,
    connection.secret_id,
    signal,
  );
  return arkbrainClient(connection, key, signal);
}

export async function deleteArkbrainSpace(
  deps: DeletionDependencies,
  spaceId: string,
  signal: AbortSignal,
) {
  const connection = await spaceMemoryConnection(deps.prisma, spaceId);
  if (!connection) return false;
  const { prisma } = deps;
  try {
    return await runAsSystem("delete the Arkbrain group before deleting its space", async () => {
      const org = connection.organization_id;
      const [group] = await prisma.$queryRaw<{ remote_id: string }[]>`
        SELECT remote_id FROM koala_organization_memory_links
        WHERE organization_id = ${org} AND space_id = ${spaceId} AND kind = 'group'
      `;
      if (!group?.remote_id) return false;
      const client = await deletionClient(deps, connection, signal);
      await deleteDirectoryRecord(client, `/v1/admin/groups/${group.remote_id}`);
      return true;
    });
  } catch (error) {
    deletionError(error);
  }
}

export async function eraseArkbrainAccount(
  deps: DeletionDependencies,
  userId: string,
  signal: AbortSignal,
) {
  if (process.env.KOALA_PILOT !== "1") return;
  const { prisma } = deps;
  try {
    await runAsSystem("erase the account's people from Arkbrain", async () => {
      const links = await prisma.$queryRaw<(MemoryConnection & { person_id: string })[]>`
        SELECT c.*, p.remote_id AS person_id
        FROM koala_organization_memory_links p
        JOIN koala_organization_memory_connections c ON c.organization_id = p.organization_id
        WHERE p.user_id = ${userId} AND p.kind = 'person' AND c.status <> 'off'
        ORDER BY c.organization_id
      `;
      for (const link of links) {
        const client = await deletionClient(deps, link, signal);
        await eraseArkbrainPerson(client, link.person_id);
      }
    });
  } catch (error) {
    deletionError(error);
  }
}
