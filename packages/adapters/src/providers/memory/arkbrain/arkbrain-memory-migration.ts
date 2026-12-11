import { createHash } from "node:crypto";
import type { HeldLease } from "@rakazo/db";
import { assertLeaseHeld } from "@rakazo/db";
import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { deleteDirectoryRecord } from "./arkbrain-directory.js";
import { memoryWriteKey } from "./arkbrain-documents.js";
import type { ImportDocument, ImportItem, ImportRevision } from "./arkbrain-import-plan.js";
import { planImportBatches } from "./arkbrain-import-plan.js";
import { MemoryArchiveError, writeMemoryArchive } from "./arkbrain-memory-archive.js";
import { returnToBase } from "./arkbrain-memory-return.js";
import type { MemoryMigration, MemoryReviewItem } from "./arkbrain-memory-transition.js";
import {
  activateMemoryConnection,
  adminClient,
  lockMemorySwitch,
  MemoryMigrationStop,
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
export type ReconcileDirectory = (
  deps: MemoryDependencies,
  connection: MemoryConnection,
  lease: HeldLease,
) => Promise<void>;

const admin = "/v1/admin";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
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
const exportedRevisions = z.object({
  data: z.object({
    document_revisions: z.array(z.object({ document_id: z.uuid(), revision: z.number() })),
  }),
});

/**
 * Removes what an earlier connection period or stopped attempt left in the tenant, so a new move
 * starts from an empty tenant: agents, then groups with their documents, then people with theirs.
 */
async function clearTenant(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  lease: HeldLease,
) {
  const org = connection.organization_id;
  const links = await deps.prisma.$queryRaw<{ kind: string; remote_id: string | null }[]>`
    SELECT kind, remote_id::text FROM koala_organization_memory_links
    WHERE organization_id = ${org} AND kind <> 'chat-channel'
  `;
  if (links.length) {
    const client = await adminClient(deps, connection, lease.signal);
    const remove = async (kinds: (kind: string) => boolean, path: string) => {
      for (const link of links)
        if (link.remote_id && kinds(link.kind))
          await deleteDirectoryRecord(client, `${admin}/${path}/${link.remote_id}`);
    };
    await remove((kind) => kind.includes(":"), "agents");
    await remove((kind) => kind === "group", "groups");
    for (const link of links)
      if (link.kind === "person" && link.remote_id) await erasePerson(client, link.remote_id);
  }
  await deps.prisma.$transaction(async (tx) => {
    await assertLeaseHeld(tx, lease);
    const secrets = await tx.$queryRaw<{ secret_id: string }[]>`
      DELETE FROM koala_organization_memory_links
      WHERE organization_id = ${org} AND kind <> 'chat-channel'
      RETURNING secret_id
    `;
    const ids = secrets.flatMap(({ secret_id }) => secret_id ?? []);
    if (ids.length) await tx.secret.deleteMany({ where: { id: { in: ids } } });
    await tx.$executeRaw`DELETE FROM koala_arkbrain_event_purges WHERE organization_id = ${org}`;
    await tx.$executeRaw`
      UPDATE koala_organization_memory_migrations SET cleared = true, updated_at = now()
      WHERE organization_id = ${org} AND phase = 'running'
    `;
  });
}

/** Erases a person with everything they wrote, shared documents included. */
async function erasePerson(client: ArkbrainClient, personId: string) {
  try {
    await client("DELETE", `${admin}/people/${personId}`, z.object({}));
  } catch (error) {
    if (!(error instanceof ArkbrainRequestError) || error.status !== 404) throw error;
  }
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
          "koala-note",
          `koala-note-scope:${note.scope}`,
          ...(note.botId ? [`koala-note-bot:${note.botId}`] : []),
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
        labels: ["koala-note", "koala-note-scope:member", `koala-note-bot:${note.botId}`],
        metadata: { scope: "member", spaceId: note.spaceId, botId: note.botId },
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
          "koala-team-learning",
          "koala-note",
          "koala-note-scope:bot",
          `koala-note-bot:${row.botId}`,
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
        labels: ["koala-entry", `koala-${entry.kind}`],
        metadata: {
          spaceId: entry.spaceId,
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
      if (error.status === 409) throw new MemoryMigrationStop("import_conflict");
      if (error.status === 413 || error.status === 422)
        throw new MemoryMigrationStop(
          "import_refused",
          batch.map((item) => asReview(item, "invalid_document")),
        );
      throw error;
    }
    for (const result of response.documents) results.set(result.import_key, result);
    done += batch.length;
    await progress(done);
  }
  return results;
}

/** Checks every document came back whole: the head text's hash and the number of revisions. */
async function verifyImport(
  client: ArkbrainClient,
  items: ImportItem[],
  results: Map<string, { id: string; masked: boolean; content_hash: string }>,
) {
  const review: MemoryReviewItem[] = [];
  const groups = new Set<string>();
  const people = new Set<string>();
  for (const item of items) {
    const result = results.get(item.document.import_key);
    if (!result) continue;
    const head = item.document.revisions.at(-1);
    if (!result.masked && head && result.content_hash !== sha256(head.body))
      review.push(asReview(item, "content_changed"));
    if (item.document.group_id) groups.add(item.document.group_id);
    if (item.document.audience === "person" && item.document.author_id)
      people.add(item.document.author_id);
  }
  const exported = new Set<string>();
  const add = (data: z.infer<typeof exportedRevisions>) => {
    for (const row of data.data.document_revisions)
      exported.add(`${row.document_id}:${row.revision}`);
  };
  for (const group of groups)
    add(await client("GET", `${admin}/groups/${group}/export`, exportedRevisions));
  // Ask for the person export version explicitly: its default can change between releases.
  for (const person of people)
    add(await client("GET", `${admin}/people/${person}/export?version=4`, exportedRevisions));
  for (const item of items) {
    const result = results.get(item.document.import_key);
    if (!result) continue;
    const count = item.document.revisions.length;
    for (let revision = 1; revision <= count; revision++)
      if (!exported.has(`${result.id}:${revision}`)) {
        review.push(asReview(item, "count_mismatch"));
        break;
      }
    if (exported.has(`${result.id}:${count + 1}`)) review.push(asReview(item, "count_mismatch"));
  }
  return review;
}

export async function migrateToArkbrain(
  deps: MemoryDependencies,
  connection: MemoryConnection,
  migration: MemoryMigration,
  lease: HeldLease,
  reconcileDirectory: ReconcileDirectory,
) {
  const org = connection.organization_id;
  if (!migration.cleared) await clearTenant(deps, connection, lease);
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
  const results = await importBatches(client, batches, (done) =>
    updateMigrationProgress(deps, org, lease, { ...total, documents_done: done }),
  );
  const imported = new Map<string, { id: string; masked: boolean; content_hash: string }>();
  for (const item of items) {
    const result = results.get(item.document.import_key);
    if (!result) review.push(asReview(item, "missing_result"));
    else if ("code" in result) review.push(asReview(item, result.code));
    else imported.set(item.document.import_key, result);
  }
  if (review.length) throw new MemoryMigrationStop("documents_refused", review);
  const mismatches = await verifyImport(client, items, imported);
  if (mismatches.length) throw new MemoryMigrationStop("verification_failed", mismatches);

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
      await lockMemorySwitch(tx, org);
      const [running] = await tx.$queryRaw<{ running: boolean }[]>`
        SELECT EXISTS (
          SELECT FROM koala_organization_memory_migrations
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
        UPDATE koala_organization_memory_connections
        SET settings = settings || jsonb_build_object('archive', ${JSON.stringify(archive)}::jsonb)
        WHERE organization_id = ${org}
      `;
      await activateMemoryConnection(tx, org);
      await tx.$executeRaw`
        UPDATE koala_organization_memory_migrations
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
