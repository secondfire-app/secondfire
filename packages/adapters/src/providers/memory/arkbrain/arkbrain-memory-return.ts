import { randomUUID } from "node:crypto";
import type { HeldLease, Prisma } from "@secondfire/db";
import { assertLeaseHeld } from "@secondfire/db";
import type { PilotEntrySnapshot } from "@secondfire/secondfire/memory/base-entries-transfer";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import {
  MemoryArchiveError,
  readMemoryArchive,
  writeMemoryArchive,
} from "./arkbrain-memory-archive.js";
import type { MemoryMigration } from "./arkbrain-memory-transition.js";
import {
  adminClient,
  groupExportPath,
  holdMemoryMove,
  lockMemorySwitch,
  MemoryMigrationStop,
  personExportPath,
  readExport,
  readMemoryDirectory,
  settleStagedSeeds,
  signalMemoryChange,
  transitionContext,
  updateMigrationProgress,
} from "./arkbrain-memory-transition.js";
import type {
  BaseMemorySnapshot,
  BaseNote,
  BasePrivateNote,
  BaseSuggestion,
} from "./base-memory-snapshot.js";
import {
  countBaseMemory,
  emptyBaseCounts,
  snapshotCounts,
  writeBaseMemory,
} from "./base-memory-snapshot.js";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";
import { currentLabels } from "./secondfire-labels.js";

type Transaction = Prisma.TransactionClient;

const exportedDocument = z.object({
  id: z.uuid(),
  scope_id: z.uuid(),
  audience: z.enum(["team", "person"]),
  author_id: z.uuid().nullable(),
  parent_id: z.uuid().nullable(),
  created_at: z.string(),
  sensitivity: z.number().optional(),
});
const exportedRevision = z.object({
  document_id: z.uuid(),
  revision: z.number(),
  author_id: z.uuid().nullable(),
  state: z.enum(["active", "review", "archived"]),
  resolution: z.string().nullable().optional(),
  decided_by: z.uuid().nullable().optional(),
  sensitivity: z.number(),
  path: z.string(),
  title: z.string(),
  body: z.string(),
  labels: z.array(z.string()),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});
const exportedData = z.object({
  data: z.object({
    documents: z.array(exportedDocument),
    document_revisions: z.array(exportedRevision),
    events: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
});
type ExportedDocument = z.infer<typeof exportedDocument> & {
  revisions: z.infer<typeof exportedRevision>[];
};

/** What a return keeps aside for the owner: level 3 and anything Base cannot hold. */
type ReturnArchive = {
  version: 1;
  organizationId: string;
  documents: { reason: string; document: ExportedDocument }[];
  events: Record<string, unknown>[];
};

const restricted = 3;
const iso = (value: string) => new Date(value).toISOString();
const stringValue = (value: unknown) => (typeof value === "string" ? value : undefined);

export async function readExports(
  client: ArkbrainClient,
  directory: Awaited<ReturnType<typeof readMemoryDirectory>>,
) {
  const documents = new Map<string, ExportedDocument>();
  const revisions = new Map<string, Map<number, z.infer<typeof exportedRevision>>>();
  const events = new Map<string, Record<string, unknown>>();
  const add = (data: z.infer<typeof exportedData>["data"]) => {
    for (const row of data.documents)
      if (!documents.has(row.id)) documents.set(row.id, { ...row, revisions: [] });
    for (const row of data.document_revisions) {
      const list = revisions.get(row.document_id) ?? new Map();
      list.set(row.revision, row);
      revisions.set(row.document_id, list);
    }
    for (const event of data.events ?? [])
      events.set(stringValue(event.id) ?? JSON.stringify(event), event);
  };
  // A linked group or person Arkbrain cannot export may still hold memory: the return stops.
  const read = async (path: string) => {
    const data = await readExport(client, path, exportedData);
    if (!data) throw new MemoryMigrationStop("export_missing");
    add(data);
  };
  for (const group of directory.groups.values()) await read(groupExportPath(group.remote_id));
  for (const person of directory.people.values()) await read(personExportPath(person.remote_id));
  for (const [id, document] of documents)
    document.revisions = [...(revisions.get(id)?.values() ?? [])].sort(
      (a, b) => a.revision - b.revision,
    );
  return { documents: [...documents.values()], events: [...events.values()] };
}

async function organizationShape(db: Pick<Transaction, "$queryRaw">, organizationId: string) {
  const spaces = await db.$queryRaw<{ id: string; owner: string | null }[]>`
    SELECT s.id, coalesce((
      SELECT m."userId" FROM space_members m WHERE m."spaceId" = s.id AND m.role = 'owner'
      ORDER BY m."createdAt", m."userId" LIMIT 1
    ), s."createdByUserId") AS owner
    FROM spaces s WHERE s."organizationId" = ${organizationId}
  `;
  const bots = await db.$queryRaw<{ id: string; space_id: string }[]>`
    SELECT b.id, b."spaceId" AS space_id FROM bots b
    JOIN spaces s ON s.id = b."spaceId" WHERE s."organizationId" = ${organizationId}
  `;
  const members = await db.$queryRaw<{ space_id: string; user_id: string }[]>`
    SELECT m."spaceId" AS space_id, m."userId" AS user_id FROM space_members m
    JOIN spaces s ON s.id = m."spaceId" WHERE s."organizationId" = ${organizationId}
  `;
  return {
    owners: new Map(spaces.map(({ id, owner }) => [id, owner])),
    bots: new Map(bots.map(({ id, space_id }) => [id, space_id])),
    members: new Set(members.map(({ space_id, user_id }) => JSON.stringify([space_id, user_id]))),
  };
}

/** Rebuilds Base rows from the Arkbrain exports. What Base cannot hold goes to the archive. */
export function rebuildBase(
  organizationId: string,
  exported: Awaited<ReturnType<typeof readExports>>,
  directory: Awaited<ReturnType<typeof readMemoryDirectory>>,
  shape: Awaited<ReturnType<typeof organizationShape>>,
) {
  const users = new Map([...directory.people.values()].map((p) => [p.remote_id, p.user_id]));
  const personScopes = new Map([...directory.people.values()].map((p) => [p.scope_id, p.user_id]));
  const groupScopes = new Map([...directory.groups.values()].map((g) => [g.scope_id, g.space_id]));
  const user = (personId: string | null | undefined) => (personId && users.get(personId)) || null;
  const snapshot: BaseMemorySnapshot = {
    version: 1,
    organizationId,
    notes: [],
    privateNotes: [],
    suggestions: [],
    entries: [],
  };
  const archive: ReturnArchive = { version: 1, organizationId, documents: [], events: [] };
  const keep = (reason: string, document: ExportedDocument) =>
    archive.documents.push({ reason, document });
  const noteKeys = new Set<string>();
  const entries = new Map<string, PilotEntrySnapshot>();
  const exceptions: ExportedDocument[] = [];

  for (const document of exported.documents) {
    const head = document.revisions.at(-1);
    if (!head) continue;
    if (
      document.sensitivity === restricted ||
      document.revisions.some(({ sensitivity }) => sensitivity === restricted)
    ) {
      keep("restricted", document);
      continue;
    }
    const spaceId = stringValue(head.metadata.spaceId);
    const owner = spaceId ? shape.owners.get(spaceId) : undefined;
    const inSpace =
      spaceId !== undefined &&
      shape.owners.has(spaceId) &&
      (groupScopes.get(document.scope_id) === spaceId || personScopes.has(document.scope_id));
    if (!spaceId || !inSpace) {
      keep("unmapped", document);
      continue;
    }
    // Documents left without an author after someone left return to the space owner.
    const author = user(document.author_id) ?? owner ?? null;
    const botId = stringValue(head.metadata.botId);
    const botInSpace = botId !== undefined && shape.bots.get(botId) === spaceId;
    const created = iso(document.created_at);

    const labels = currentLabels(head.labels);
    if (labels.includes("secondfire-team-learning")) {
      if (!botInSpace || !botId || !author) {
        keep("unmapped", document);
        continue;
      }
      const proposal = document.revisions.find(({ state }) => state === "review") ?? head;
      const decided = document.revisions.find(
        ({ resolution }) => resolution === "approved" || resolution === "rejected",
      );
      const status =
        head.state === "review"
          ? "pending"
          : (decided?.resolution ?? (head.state === "active" ? "approved" : "rejected"));
      const reviewer =
        user(decided?.decided_by) ?? (status === "pending" ? null : user(head.author_id));
      const suggestion: BaseSuggestion = {
        id: document.id,
        spaceId,
        botId,
        proposerUserId: user(proposal.author_id) ?? author,
        sourceRunId: null,
        sourceThreadId: null,
        content: proposal.body,
        status,
        reviewerUserId: reviewer,
        reviewedAt: status === "pending" ? null : iso(head.created_at),
        createdAt: iso(proposal.created_at),
        updatedAt: iso(head.created_at),
      };
      snapshot.suggestions.push(suggestion);
      // An approved proposal that is still an active note keeps teaching its bot.
      if (head.state !== "active") continue;
    } else if (labels.includes("secondfire-entry")) {
      const entry: PilotEntrySnapshot = {
        id: document.id,
        spaceId,
        authorId: author,
        kind: labels.includes("secondfire-rule") ? "rule" : "sheet",
        exceptionOf: document.parent_id,
        revisions: document.revisions.map((revision) => ({
          id: randomUUID(),
          revision: revision.revision,
          title: revision.title,
          body: revision.body,
          state: revision.state,
          editorId: user(revision.author_id),
          createdAt: iso(revision.created_at),
        })),
      };
      if (document.parent_id) exceptions.push(document);
      entries.set(document.id, entry);
      continue;
    }

    if (!labels.includes("secondfire-note")) {
      keep("unmapped", document);
      continue;
    }
    // Removed notes are archived in Arkbrain; Base removes notes outright.
    if (head.state !== "active") continue;
    const history = document.revisions
      .filter(({ state }) => state === "active")
      .map((revision) => ({
        id: randomUUID(),
        revision: revision.revision,
        content: revision.body,
        sourceRunId: null,
        sourceThreadId: null,
        createdAt: iso(revision.created_at),
      }));
    const scope = stringValue(head.metadata.scope);
    const common = {
      id: document.id,
      spaceId,
      path: head.path,
      content: head.body,
      revision: head.revision,
      createdAt: created,
      updatedAt: iso(head.created_at),
      revisions: history,
    };
    if (scope === "member" && document.audience === "person") {
      const member = personScopes.get(document.scope_id);
      const key = JSON.stringify([spaceId, botId, member, head.path]);
      if (!member || !botInSpace || !botId || noteKeys.has(key)) {
        keep(noteKeys.has(key) ? "duplicate" : "unmapped", document);
        continue;
      }
      noteKeys.add(key);
      const note: BasePrivateNote = { ...common, botId, memberUserId: member };
      snapshot.privateNotes.push(note);
      continue;
    }
    // A note in the space visible to one person is that person's private note with the bot. If
    // the person left the space, it goes to the space owner.
    if (document.audience === "person" && groupScopes.get(document.scope_id) === spaceId) {
      const writer = user(document.author_id);
      const member =
        writer && shape.members.has(JSON.stringify([spaceId, writer])) ? writer : owner;
      const key = JSON.stringify([spaceId, botId, member, head.path]);
      if (!member || !botInSpace || !botId || noteKeys.has(key)) {
        keep(noteKeys.has(key) ? "duplicate" : "unmapped", document);
        continue;
      }
      noteKeys.add(key);
      snapshot.privateNotes.push({ ...common, botId, memberUserId: member });
      continue;
    }
    if ((scope !== "user" && scope !== "bot") || document.audience !== "team" || !author) {
      keep("unmapped", document);
      continue;
    }
    if (scope === "bot" && !botInSpace) {
      keep("unmapped", document);
      continue;
    }
    const key = JSON.stringify([spaceId, scope, scope === "bot" ? botId : null, head.path]);
    if (noteKeys.has(key)) {
      keep("duplicate", document);
      continue;
    }
    noteKeys.add(key);
    const note: BaseNote = {
      ...common,
      userId: author,
      botId: scope === "bot" ? (botId ?? null) : null,
      scope,
      revisionAuthors: {},
    };
    snapshot.notes.push(note);
  }
  for (const document of exceptions) {
    const parent = document.parent_id ? entries.get(document.parent_id) : undefined;
    if (!parent || parent.spaceId !== entries.get(document.id)?.spaceId) {
      entries.delete(document.id);
      keep("unmapped", document);
    }
  }
  snapshot.entries = [...entries.values()];
  archive.events = exported.events.filter((event) => event.sensitivity === restricted);
  return { snapshot, archive };
}

function sameCounts(left: Record<string, number>, right: Record<string, number>) {
  return Object.keys(emptyBaseCounts).every((name) => left[name] === right[name]);
}

/** «Bring the notes back to Secondfire and disconnect»: Arkbrain exports become Base rows again. */
export async function returnToBase(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  migration: MemoryMigration,
  lease: HeldLease,
) {
  const org = connection.organization_id;
  const client = await adminClient(deps, connection, lease.signal);
  const directory = await readMemoryDirectory(deps.prisma, org);
  const exported = await readExports(client, directory);
  const shape = await organizationShape(deps.prisma, org);
  const { snapshot, archive } = rebuildBase(org, exported, directory, shape);
  const total = exported.documents.length;
  await updateMigrationProgress(deps, org, lease, { documents_total: total, documents_done: 0 });

  let returnArchive: Awaited<ReturnType<typeof writeMemoryArchive>> | undefined;
  if (archive.documents.length || archive.events.length) {
    try {
      returnArchive = await writeMemoryArchive(
        deps,
        org,
        "return",
        archive,
        transitionContext(org, lease.signal),
      );
    } catch (error) {
      if (error instanceof MemoryArchiveError) throw new MemoryMigrationStop("archive_failed");
      throw error;
    }
  }

  await deps.prisma.$transaction(
    async (tx) => {
      await assertLeaseHeld(tx, lease);
      await holdMemoryMove(tx, org);
      const [running] = await tx.$queryRaw<{ running: boolean }[]>`
        SELECT EXISTS (
          SELECT FROM secondfire_organization_memory_migrations m
          JOIN secondfire_organization_memory_connections c USING (organization_id)
          WHERE m.organization_id = ${org} AND m.migration_id = ${migration.migration_id}::uuid
            AND m.phase = 'running' AND m.direction = 'to_base' AND c.status = 'migrating_back'
        ) AS running
      `;
      if (!running?.running) return;
      if (!sameCounts(await countBaseMemory(tx, org), emptyBaseCounts))
        throw new MemoryMigrationStop("base_not_empty");
      await writeBaseMemory(deps.prisma, tx, snapshot);
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_connections
        SET status = 'off', retry_after = NULL,
          settings = CASE WHEN ${JSON.stringify(returnArchive ?? null)}::jsonb = 'null'::jsonb THEN settings
            ELSE settings || jsonb_build_object('return_archive', ${JSON.stringify(returnArchive ?? null)}::jsonb) END
        WHERE organization_id = ${org}
      `;
      // Bots and spaces created during the return get their first note, counted with the rest.
      const seeded = await settleStagedSeeds(tx, org);
      const expected = snapshotCounts(snapshot);
      expected.notes += seeded;
      if (!sameCounts(await countBaseMemory(tx, org), expected))
        throw new MemoryMigrationStop("verification_failed");
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_migrations
        SET phase = 'done', stop_reason = NULL, review = '[]'::jsonb,
          documents_total = ${total + seeded}, documents_done = ${total + seeded}, updated_at = now()
        WHERE organization_id = ${org}
      `;
      await signalMemoryChange(tx, org);
    },
    { timeout: 120_000 },
  );
}

/**
 * «Disconnect cold»: for an Arkbrain server that is gone for good. Memory switches off on empty
 * Base tables; the encrypted archive stays for a restore the administrator starts. The directory
 * links stay: if the same tenant comes back, a new connection finds what it still holds.
 */
export async function disconnectCold(tx: Transaction, organizationId: string) {
  await lockMemorySwitch(tx, organizationId);
  await tx.$executeRaw`DELETE FROM secondfire_arkbrain_event_purges WHERE organization_id = ${organizationId}`;
  await tx.$executeRaw`DELETE FROM secondfire_organization_memory_migrations WHERE organization_id = ${organizationId}`;
  await tx.$executeRaw`
    UPDATE secondfire_organization_memory_connections SET status = 'off', retry_after = NULL,
      settings = settings || '{"restore_offered": true}'::jsonb
    WHERE organization_id = ${organizationId}
  `;
  await settleStagedSeeds(tx, organizationId);
  await signalMemoryChange(tx, organizationId);
}

const archiveRecord = z.object({ id: z.uuid() });

/**
 * Restores the migration archive into empty Base tables. Rows whose space or bot no longer
 * exists are left out and counted.
 */
export async function restoreMemoryArchive(deps: MemoryDependencies, organizationId: string) {
  const [connection] = await deps.prisma.$queryRaw<{ status: string; archive: unknown }[]>`
    SELECT status, settings->'archive' AS archive FROM secondfire_organization_memory_connections
    WHERE organization_id = ${organizationId}
  `;
  const record = archiveRecord.safeParse(connection?.archive);
  if (connection?.status !== "off" || !record.success) return undefined;
  const content = await readMemoryArchive(deps, organizationId, record.data.id);
  const archived = JSON.parse(content.toString("utf8")) as BaseMemorySnapshot;
  if (archived.version !== 1 || archived.organizationId !== organizationId)
    throw new MemoryArchiveError();
  return deps.prisma.$transaction(
    async (tx) => {
      await lockMemorySwitch(tx, organizationId);
      const [state] = await tx.$queryRaw<{ status: string; running: boolean }[]>`
        SELECT c.status, EXISTS (
          SELECT FROM secondfire_organization_memory_migrations m
          WHERE m.organization_id = c.organization_id AND m.phase = 'running'
        ) AS running
        FROM secondfire_organization_memory_connections c WHERE c.organization_id = ${organizationId}
      `;
      if (state?.status !== "off" || state.running) return undefined;
      if (!sameCounts(await countBaseMemory(tx, organizationId), emptyBaseCounts))
        return { restored: false as const, reason: "base_not_empty" };
      const shape = await organizationShape(tx, organizationId);
      const botIn = (botId: string | null, spaceId: string) =>
        botId === null || shape.bots.get(botId) === spaceId;
      const snapshot: BaseMemorySnapshot = {
        ...archived,
        notes: archived.notes.filter(
          (note) => shape.owners.has(note.spaceId) && botIn(note.botId, note.spaceId),
        ),
        privateNotes: archived.privateNotes.filter(
          (note) => shape.owners.has(note.spaceId) && botIn(note.botId, note.spaceId),
        ),
        suggestions: archived.suggestions.filter(
          (row) => shape.owners.has(row.spaceId) && botIn(row.botId, row.spaceId),
        ),
        entries: [],
      };
      const entryIds = new Set(
        archived.entries.filter((entry) => shape.owners.has(entry.spaceId)).map(({ id }) => id),
      );
      snapshot.entries = archived.entries.filter(
        (entry) =>
          entryIds.has(entry.id) && (!entry.exceptionOf || entryIds.has(entry.exceptionOf)),
      );
      await writeBaseMemory(deps.prisma, tx, snapshot);
      if (!sameCounts(await countBaseMemory(tx, organizationId), snapshotCounts(snapshot)))
        throw new MemoryArchiveError();
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_archives SET restored_at = now()
        WHERE id = ${record.data.id}::uuid AND organization_id = ${organizationId}
      `;
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_connections SET settings = settings - 'restore_offered'
        WHERE organization_id = ${organizationId}
      `;
      await signalMemoryChange(tx, organizationId);
      const all = snapshotCounts(archived);
      const kept = snapshotCounts(snapshot);
      return {
        restored: true as const,
        skipped: Object.keys(all).reduce(
          (sum, name) => sum + all[name as keyof typeof all] - kept[name as keyof typeof kept],
          0,
        ),
      };
    },
    { timeout: 120_000 },
  );
}
