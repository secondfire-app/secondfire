import type { HeldLease } from "@secondfire/db";
import { assertLeaseHeld } from "@secondfire/db";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { memoryContentHash, memoryWriteKey, privateSpaceMetadata } from "./arkbrain-documents.js";
import type { ImportDocument, ImportItem, ImportRevision } from "./arkbrain-import-plan.js";
import { planImportBatches } from "./arkbrain-import-plan.js";
import { MemoryArchiveError, writeMemoryArchive } from "./arkbrain-memory-archive.js";
import { returnToBase } from "./arkbrain-memory-return.js";
import type { MemoryMigration, MemoryReviewItem } from "./arkbrain-memory-transition.js";
import {
  activateMemoryConnection,
  adminClient,
  groupExportPath,
  holdMemoryMove,
  MemoryMigrationStop,
  personExportPath,
  readExport,
  readMemoryDirectory,
  readMemoryMigration,
  signalMemoryChange,
  stopMemoryMigration,
  transitionContext,
  updateMigrationProgress,
} from "./arkbrain-memory-transition.js";
import type { BaseMemorySnapshot } from "./base-memory-snapshot.js";
import {
  countBaseMemory,
  deleteBaseMemory,
  emptyBaseCounts,
  noteHistory,
  readBaseMemory,
} from "./base-memory-snapshot.js";
import type { MemoryConnection, MemoryDependencies } from "./organization-memory.js";

type Directory = Awaited<ReturnType<typeof readMemoryDirectory>>;
type ReconcileDirectory = (
  deps: MemoryDependencies,
  connection: MemoryConnection,
  lease: HeldLease,
) => Promise<void>;

const admin = "/v1/admin";
const reviewTitle = (title: string) => [...title].slice(0, 120).join("");

const importResult = z.union([
  z.object({
    import_key: z.string(),
    id: z.uuid(),
    masked: z.boolean(),
    content_hash: z.string(),
  }),
  z.object({ import_key: z.string(), code: z.string() }),
]);
const importResponse = z.object({ documents: z.array(importResult) });
const tenantExport = z.object({
  data: z.object({
    documents: z.array(z.object({ id: z.uuid() })),
    document_revisions: z.array(
      z.object({ document_id: z.uuid(), revision: z.number(), body: z.string() }),
    ),
    events: z.array(z.unknown()).optional(),
  }),
});
type DirectoryRecords = { groups: string[]; people: string[] };
const retiredDirectory = z.object({
  base_url: z.string(),
  tenant_id: z.string(),
  groups: z.array(z.uuid()),
  people: z.array(z.uuid()),
});
type RetiredDirectory = z.infer<typeof retiredDirectory>;

/** The groups and people an organization left in a tenant when it moved to another one. */
export function retiredDirectories(settings: unknown) {
  const list = (settings as { retired_directories?: unknown } | null)?.retired_directories;
  return z
    .array(retiredDirectory)
    .catch([])
    .parse(list ?? []);
}

/** What Koala can reach in the tenant through the groups and people it linked there. */
async function readTenantContent(client: ArkbrainClient, records: DirectoryRecords) {
  const documents = new Set<string>();
  const revisions = new Map<string, string | null>();
  const gone: DirectoryRecords = { groups: [], people: [] };
  let events = 0;
  const read = async (kind: keyof DirectoryRecords, id: string) => {
    const path = kind === "groups" ? groupExportPath(id) : personExportPath(id);
    const data = await readExport(client, path, tenantExport);
    if (!data) {
      gone[kind].push(id);
      return;
    }
    for (const row of data.documents) documents.add(row.id);
    for (const row of data.document_revisions) {
      const key = `${row.document_id}:${row.revision}`;
      const digest = memoryContentHash(row.body);
      const previous = revisions.get(key);
      revisions.set(key, previous === undefined || previous === digest ? digest : null);
    }
    events += data.events?.length ?? 0;
  };
  for (const id of new Set(records.groups)) await read("groups", id);
  for (const id of new Set(records.people)) await read("people", id);
  return { documents, revisions, events, gone };
}

const linkedRecords = (directory: Directory): DirectoryRecords => ({
  groups: [...directory.groups.values()].map(({ remote_id }) => remote_id),
  people: [...directory.people.values()].map(({ remote_id }) => remote_id),
});

const count = z.number().int().nonnegative();
const tenantCounts = z.object({
  counts: z.object({ documents: count, revisions: count, events: count, facts: count }),
});
const openImports = z.object({ imports: z.array(z.object({ import_key: z.string() })) });
const rollback = z.object({
  documents_removed: count,
  revisions_removed: count,
  unknown: z.array(z.string()),
  dry_run: z.boolean(),
});

async function checkTenantEmpty(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  migration: MemoryMigration,
  lease: HeldLease,
) {
  const org = connection.organization_id;
  const client = await adminClient(deps, connection, lease.signal);
  const pending = (await client("GET", `${admin}/imports`, openImports)).imports;
  const owned = new Set(migration.import_keys ?? []);
  let legacy: ImportItem[] | undefined;
  if (migration.restart_import && migration.import_keys === null) {
    // Older releases kept only the migration ID. Keys for sources that no longer exist cannot be recovered.
    legacy = buildImport(
      await readBaseMemory(deps.prisma, org),
      await readMemoryDirectory(deps.prisma, org),
      migration.migration_id,
    ).items;
    for (const { document } of legacy) owned.add(document.import_key);
  }

  if (pending.some(({ import_key }) => !owned.has(import_key)))
    throw new MemoryMigrationStop("tenant_not_empty");
  if (migration.restart_import) {
    for (const { import_key } of pending) {
      try {
        await client("DELETE", `${admin}/imports/${encodeURIComponent(import_key)}`, z.object({}));
      } catch (error) {
        if (!(error instanceof ArkbrainRequestError && error.status === 404)) throw error;
      }
    }
    const keys = [...owned];
    // Children precede their parents when rollback spans more than one request.
    for (let end = keys.length; end > 0; end -= 1000) {
      const import_keys = keys.slice(Math.max(0, end - 1000), end);
      try {
        await client("POST", `${admin}/imports/rollback`, rollback, {
          import_keys,
          dry_run: false,
        });
      } catch (error) {
        if (error instanceof ArkbrainRequestError && error.code === "import_changed") {
          const changed = new Set(error.changed ?? []);
          const items =
            legacy ??
            buildImport(
              await readBaseMemory(deps.prisma, org),
              await readMemoryDirectory(deps.prisma, org),
              migration.migration_id,
            ).items;
          throw new MemoryMigrationStop(
            "import_conflict",
            items
              .filter(({ document }) => changed.has(document.import_key))
              .map((item) => asReview(item, "import_changed")),
          );
        }
        throw error;
      }
    }
  }

  const { counts } = await client("GET", `${admin}/tenant`, tenantCounts);
  if (Object.values(counts).some(Boolean)) throw new MemoryMigrationStop("tenant_not_empty");
  const retired = retiredDirectories(connection.settings);
  const here = (entry: RetiredDirectory) =>
    entry.base_url === connection.base_url && entry.tenant_id === connection.tenant_id;
  const records = linkedRecords(await readMemoryDirectory(deps.prisma, org));
  const content = await readTenantContent(client, records);
  if (content.documents.size || content.events) throw new MemoryMigrationStop("tenant_not_empty");
  await deps.prisma.$transaction(async (tx) => {
    await assertLeaseHeld(tx, lease);
    // Records Arkbrain no longer has are created again by the directory synchronization.
    const secrets = await tx.$queryRaw<{ secret_id: string | null }[]>`
      DELETE FROM secondfire_organization_memory_links l
      WHERE l.organization_id = ${org} AND (
        l.space_id IN (SELECT g.space_id FROM secondfire_organization_memory_links g
          WHERE g.organization_id = ${org} AND g.kind = 'group' AND g.remote_id = ANY(${content.gone.groups}::uuid[]))
        OR l.user_id IN (SELECT p.user_id FROM secondfire_organization_memory_links p
          WHERE p.organization_id = ${org} AND p.kind = 'person' AND p.remote_id = ANY(${content.gone.people}::uuid[])))
      RETURNING l.secret_id
    `;
    const ids = secrets.flatMap(({ secret_id }) => secret_id ?? []);
    if (ids.length) await tx.secret.deleteMany({ where: { id: { in: ids } } });
    await tx.$executeRaw`
      UPDATE secondfire_organization_memory_connections
      SET settings = settings || jsonb_build_object('retired_directories',
        ${JSON.stringify(retired.filter((entry) => !here(entry)))}::jsonb)
      WHERE organization_id = ${org}
    `;
    await tx.$executeRaw`
      UPDATE secondfire_organization_memory_migrations SET tenant_checked = true, restart_import = false, import_keys = NULL, updated_at = now()
      WHERE organization_id = ${org} AND migration_id = ${migration.migration_id}::uuid
        AND phase = 'running'
    `;
  });
}

function buildImport(
  snapshot: BaseMemorySnapshot,
  directory: Directory,
  migrationId: string,
): { items: ImportItem[]; review: MemoryReviewItem[] } {
  const items: ImportItem[] = [];
  const review: MemoryReviewItem[] = [];
  const person = (userId: string | null | undefined) =>
    (userId && directory.people.get(userId)?.remote_id) || null;
  const key = (table: string, id: string) =>
    memoryWriteKey("koala-base-import", migrationId, table, id);
  const groupOf = (
    source: ImportItem["source"],
  ): Pick<ImportDocument, "scope_id" | "group_id" | "space_id"> | undefined => {
    const group = directory.groups.get(source.spaceId);
    if (group)
      return {
        scope_id: group.scope_id,
        group_id: group.remote_id,
        space_id: group.remote_space_id,
      };
    review.push({ ...source, title: reviewTitle(source.title), code: "space_unavailable" });
  };
  const common = { sensitivity: 1, sensitivity_ceiling: 1 } as const;

  for (const note of snapshot.notes) {
    const source = { kind: "note" as const, id: note.id, spaceId: note.spaceId, title: note.path };
    const group = groupOf(source);
    if (!group) continue;
    items.push({
      source,
      document: {
        ...common,
        ...group,
        import_key: key("memory_documents", note.id),
        author_id: person(note.userId),
        audience: "team",
        state: "active",
        editable_by: "members",
        path: note.path,
        title: note.path,
        labels: [
          "secondfire-note",
          `secondfire-note-scope:${note.scope}`,
          ...(note.botId ? [`secondfire-note-bot:${note.botId}`] : []),
        ],
        metadata: {
          scope: note.scope,
          spaceId: note.spaceId,
          ...(note.botId && { botId: note.botId }),
        },
        revisions: noteHistory(note).map((revision) => ({
          body: revision.content,
          person_id: person(revision.id ? note.revisionAuthors[revision.id] : null),
          created_at: revision.createdAt,
        })),
      },
    });
  }

  for (const note of snapshot.privateNotes) {
    const source = {
      kind: "private_note" as const,
      id: note.id,
      spaceId: note.spaceId,
      title: note.path,
    };
    const member = directory.people.get(note.memberUserId);
    if (!member) {
      review.push({ ...source, code: "person_unavailable" });
      continue;
    }
    items.push({
      source,
      document: {
        ...common,
        import_key: key("member_memory_documents", note.id),
        scope_id: member.scope_id,
        author_id: member.remote_id,
        audience: "person",
        state: "active",
        editable_by: "members",
        path: note.path,
        title: note.path,
        labels: [
          "secondfire-note",
          "secondfire-note-scope:member",
          `secondfire-note-bot:${note.botId}`,
        ],
        metadata: {
          scope: "member",
          spaceId: note.spaceId,
          botId: note.botId,
          ...privateSpaceMetadata(note.spaceId),
        },
        revisions: noteHistory(note).map((revision) => ({
          body: revision.content,
          person_id: member.remote_id,
          created_at: revision.createdAt,
        })),
      },
    });
  }

  for (const row of snapshot.suggestions) {
    const source = {
      kind: "proposal" as const,
      id: row.id,
      spaceId: row.spaceId,
      title: "Team learning",
    };
    const group = groupOf(source);
    if (!group) continue;
    const importKey = key("memory_suggestions", row.id);
    const proposal: ImportRevision = {
      body: row.content,
      person_id: person(row.proposerUserId),
      created_at: row.createdAt,
      state: "review",
    };
    // A decided proposal keeps its decision on the proposal and ends archived.
    const decided = row.status === "approved" || row.status === "rejected";
    items.push({
      source,
      document: {
        ...common,
        ...group,
        import_key: importKey,
        author_id: person(row.proposerUserId),
        audience: "team",
        state: decided ? "archived" : "review",
        editable_by: "members",
        path: `team-learning/${importKey}.md`,
        title: "Team learning",
        labels: [
          "secondfire-team-learning",
          "secondfire-note",
          "secondfire-note-scope:bot",
          `secondfire-note-bot:${row.botId}`,
        ],
        metadata: { botId: row.botId, spaceId: row.spaceId, scope: "bot" },
        revisions: decided
          ? [
              { ...proposal, resolution: row.status as "approved" | "rejected" },
              {
                body: row.content,
                person_id: person(row.reviewerUserId),
                created_at: row.reviewedAt ?? row.updatedAt,
                state: "archived",
              },
            ]
          : [proposal],
      },
    });
  }

  for (const entry of snapshot.entries) {
    const head = entry.revisions.at(-1);
    if (!head) continue;
    const source = {
      kind: entry.exceptionOf ? ("exception" as const) : entry.kind,
      id: entry.id,
      spaceId: entry.spaceId,
      title: head.title,
    };
    const group = groupOf(source);
    if (!group) continue;
    const author = person(entry.authorId);
    if (entry.exceptionOf && !author) {
      review.push({ ...source, title: reviewTitle(source.title), code: "person_unavailable" });
      continue;
    }
    items.push({
      source,
      document: {
        ...common,
        ...group,
        import_key: key("koala_pilot_memory_entries", entry.id),
        author_id: author,
        audience: entry.exceptionOf ? "person" : "team",
        state: head.state,
        editable_by: "author",
        path: `memory/${entry.kind}.md`,
        title: head.title,
        labels: ["secondfire-entry", `secondfire-${entry.kind}`],
        metadata: {
          spaceId: entry.spaceId,
          ...(entry.exceptionOf && privateSpaceMetadata(entry.spaceId)),
          ...(head.state === "review" && { reviewKind: "archive" }),
        },
        ...(entry.exceptionOf && {
          parent_import_key: key("koala_pilot_memory_entries", entry.exceptionOf),
        }),
        revisions: entry.revisions.map((revision) => {
          const editor = person(revision.editorId);
          return {
            body: revision.body,
            title: revision.title,
            // A private exception only carries its author's revisions.
            person_id: entry.exceptionOf && editor !== author ? null : editor,
            created_at: revision.createdAt,
            state: revision.state,
            ...(revision !== head && revision.state === "review" && { resolution: "superseded" }),
          };
        }),
      },
    });
  }
  return { items, review };
}

function asReview(item: ImportItem, code: string): MemoryReviewItem {
  return { ...item.source, title: reviewTitle(item.source.title), code };
}

async function importBatches(
  client: ArkbrainClient,
  batches: ImportItem[][],
  progress: (done: number) => Promise<void>,
) {
  const results = new Map<string, z.infer<typeof importResult>>();
  let done = 0;
  for (const batch of batches) {
    let response: z.infer<typeof importResponse>;
    try {
      response = await client("POST", `${admin}/import`, importResponse, {
        documents: batch.map(({ document }) => document),
      });
    } catch (error) {
      if (!(error instanceof ArkbrainRequestError) || error.status === undefined) throw error;
      // A key conflict rolls back the whole batch; a refused batch names no document.
      if (error.code === "import_out_of_order") throw error;
      if (error.status === 409) throw new MemoryMigrationStop("import_conflict");
      if (error.status === 413 || error.status === 422)
        throw new MemoryMigrationStop(
          "import_refused",
          batch.map((item) => asReview(item, "invalid_document")),
        );
      throw error;
    }
    for (const result of response.documents) {
      if ("code" in result) {
        const item = batch.find(({ document }) => document.import_key === result.import_key);
        throw new MemoryMigrationStop(
          "documents_refused",
          item ? [asReview(item, result.code)] : [],
        );
      }
      results.set(result.import_key, result);
    }
    done += batch.filter(({ document }) => !document.more_parts).length;
    await progress(done);
  }
  return results;
}

/**
 * Checks every document came back whole, the head text's hash and the number of revisions, and
 * that the tenant holds nothing else Koala can reach.
 */
async function verifyImport(
  client: ArkbrainClient,
  directory: Directory,
  items: ImportItem[],
  results: Map<string, { id: string; masked: boolean; content_hash: string }>,
) {
  const review: MemoryReviewItem[] = [];
  for (const item of items) {
    const result = results.get(item.document.import_key);
    const head = item.document.revisions.at(-1);
    if (result && !result.masked && head && result.content_hash !== memoryContentHash(head.body))
      review.push(asReview(item, "content_changed"));
  }
  const content = await readTenantContent(client, linkedRecords(directory));
  const imported = new Set<string>();
  for (const item of items) {
    const result = results.get(item.document.import_key);
    if (!result) continue;
    imported.add(result.id);
    const count = item.document.revisions.length;
    for (let revision = 1; revision <= count; revision++)
      if (!content.revisions.has(`${result.id}:${revision}`)) {
        review.push(asReview(item, "count_mismatch"));
        break;
      }
    if (result.masked && content.revisions.get(`${result.id}:${count}`) !== result.content_hash)
      review.push(asReview(item, "content_changed"));
    if (content.revisions.has(`${result.id}:${count + 1}`))
      review.push(asReview(item, "count_mismatch"));
  }
  const extra = [...content.documents].some((id) => !imported.has(id));
  const { counts } = await client("GET", `${admin}/tenant`, tenantCounts);
  return {
    review,
    foreign:
      extra ||
      counts.events > 0 ||
      counts.facts > 0 ||
      counts.documents !== imported.size ||
      counts.revisions !== content.revisions.size,
  };
}

async function migrateToArkbrain(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  migration: MemoryMigration,
  lease: HeldLease,
  reconcileDirectory: ReconcileDirectory,
) {
  const org = connection.organization_id;
  if (!migration.tenant_checked) await checkTenantEmpty(deps, connection, migration, lease);
  await reconcileDirectory(deps, connection, lease);
  const snapshot = await readBaseMemory(deps.prisma, org);
  const directory = await readMemoryDirectory(deps.prisma, org);
  const { items, review } = buildImport(snapshot, directory, migration.migration_id);
  const { batches, oversized } = planImportBatches(items);
  review.push(...oversized.map((item) => asReview(item, "too_large")));
  if (review.length) throw new MemoryMigrationStop("documents_need_review", review);

  const client = await adminClient(deps, connection, lease.signal);
  const total = { documents_total: items.length, documents_done: 0 };
  await updateMigrationProgress(deps, org, lease, total);
  const keys = [
    ...new Set(batches.flatMap((batch) => batch.map(({ document }) => document.import_key))),
  ];
  await deps.prisma.$transaction(async (tx) => {
    await assertLeaseHeld(tx, lease);
    // Keep the keys from every attempt, including sources removed before a retry.
    const allKeys = [
      ...new Set([...(migration.restart_import ? [] : (migration.import_keys ?? [])), ...keys]),
    ];
    const recorded = await tx.$executeRaw`
      UPDATE secondfire_organization_memory_migrations SET import_keys = ${allKeys}::text[]
      WHERE organization_id = ${org} AND migration_id = ${migration.migration_id}::uuid
        AND phase = 'running'
    `;
    if (!recorded) throw new MemoryMigrationStop("cancelled");
  });
  const send = () =>
    importBatches(client, batches, (done) =>
      updateMigrationProgress(deps, org, lease, { ...total, documents_done: done }),
    );
  let results: Awaited<ReturnType<typeof send>>;
  try {
    results = await send();
  } catch (error) {
    if (!(error instanceof ArkbrainRequestError && error.code === "import_out_of_order"))
      throw error;
    try {
      results = await send();
    } catch (replayError) {
      if (replayError instanceof ArkbrainRequestError && replayError.code === "import_out_of_order")
        throw new MemoryMigrationStop("import_conflict");
      throw replayError;
    }
  }
  const imported = new Map<string, { id: string; masked: boolean; content_hash: string }>();
  for (const item of items) {
    const result = results.get(item.document.import_key);
    if (!result) review.push(asReview(item, "missing_result"));
    else if ("code" in result) review.push(asReview(item, result.code));
    else imported.set(item.document.import_key, result);
  }
  if (review.length) throw new MemoryMigrationStop("documents_refused", review);
  const verified = await verifyImport(client, directory, items, imported);
  if (verified.review.length) throw new MemoryMigrationStop("verification_failed", verified.review);
  // Documents left by an earlier attempt whose Base source changed or went away.
  if (verified.foreign) throw new MemoryMigrationStop("tenant_not_empty");

  // Nothing leaves Postgres before the encrypted archive is written and read back.
  let archive: Awaited<ReturnType<typeof writeMemoryArchive>>;
  try {
    archive = await writeMemoryArchive(
      deps,
      org,
      "migration",
      snapshot,
      transitionContext(org, lease.signal),
    );
  } catch (error) {
    if (error instanceof MemoryArchiveError) throw new MemoryMigrationStop("archive_failed");
    throw error;
  }

  await deps.prisma.$transaction(
    async (tx) => {
      await assertLeaseHeld(tx, lease);
      await holdMemoryMove(tx, org);
      const [running] = await tx.$queryRaw<{ running: boolean }[]>`
        SELECT EXISTS (
          SELECT FROM secondfire_organization_memory_migrations
          WHERE organization_id = ${org} AND migration_id = ${migration.migration_id}::uuid
            AND phase = 'running' AND direction = 'to_arkbrain'
        ) AS running
      `;
      if (!running?.running) return;
      await deleteBaseMemory(tx, snapshot);
      const left = await countBaseMemory(tx, org);
      if (
        Object.entries(emptyBaseCounts).some(
          ([name, count]) => left[name as keyof typeof left] !== count,
        )
      )
        throw new MemoryMigrationStop("verification_failed");
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_connections
        SET settings = settings || jsonb_build_object('archive', ${JSON.stringify(archive)}::jsonb)
        WHERE organization_id = ${org}
      `;
      await activateMemoryConnection(tx, org);
      await tx.$executeRaw`
        UPDATE secondfire_organization_memory_migrations
        SET phase = 'done', stop_reason = NULL, review = '[]'::jsonb,
          documents_done = documents_total, updated_at = now()
        WHERE organization_id = ${org}
      `;
      await signalMemoryChange(tx, org);
    },
    { timeout: 120_000 },
  );
}

/**
 * Moves memory one step for an organization in `migrating` or `migrating_back`. Returns true when
 * the move finished or stopped, so the caller reads the connection again.
 */
export async function runMemoryMigration(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  lease: HeldLease,
  reconcileDirectory: ReconcileDirectory,
) {
  const org = connection.organization_id;
  const migration = await readMemoryMigration(deps.prisma, org);
  if (migration?.phase !== "running") return false;
  const status = migration.direction === "to_arkbrain" ? "migrating" : "migrating_back";
  if (connection.status !== status) return false;
  try {
    if (migration.direction === "to_arkbrain")
      await migrateToArkbrain(deps, connection, migration, lease, reconcileDirectory);
    else await returnToBase(deps, connection, migration, lease);
  } catch (error) {
    const refused =
      error instanceof ArkbrainRequestError &&
      error.status !== undefined &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429;
    if (!(error instanceof MemoryMigrationStop) && !refused) throw error;
    const stop =
      error instanceof MemoryMigrationStop ? error : new MemoryMigrationStop("arkbrain_refused");
    await stopMemoryMigration(deps, org, { reason: stop.reason, review: stop.review }, lease);
  }
  return true;
}
