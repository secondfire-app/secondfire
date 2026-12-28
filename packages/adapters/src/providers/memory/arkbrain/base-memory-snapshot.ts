import type { Prisma, PrismaClient } from "@secondfire/db";
import type { PilotEntrySnapshot } from "@secondfire/secondfire/memory/base-entries-transfer";
import {
  deletePilotEntries,
  readPilotEntries,
  writePilotEntries,
} from "@secondfire/secondfire/memory/base-entries-transfer";

type Revision = {
  id: string;
  revision: number;
  content: string;
  sourceRunId: string | null;
  sourceThreadId: string | null;
  createdAt: string;
};
export type BaseNote = {
  id: string;
  spaceId: string;
  userId: string;
  botId: string | null;
  scope: string;
  path: string;
  content: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  revisions: Revision[];
  /** The user who started each revision's run, when Koala recorded it. */
  revisionAuthors: Record<string, string>;
};
export type BasePrivateNote = Omit<BaseNote, "userId" | "scope" | "botId" | "revisionAuthors"> & {
  botId: string;
  memberUserId: string;
};
export type BaseSuggestion = {
  id: string;
  spaceId: string;
  botId: string;
  proposerUserId: string;
  sourceRunId: string | null;
  sourceThreadId: string | null;
  content: string;
  status: string;
  reviewerUserId: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type BaseMemorySnapshot = {
  version: 1;
  organizationId: string;
  notes: BaseNote[];
  privateNotes: BasePrivateNote[];
  suggestions: BaseSuggestion[];
  entries: PilotEntrySnapshot[];
};

const iso = (value: Date) => value.toISOString();
const revisionRow = (row: {
  id: string;
  revision: number;
  content: string;
  sourceRunId: string | null;
  sourceThreadId: string | null;
  createdAt: Date;
}): Revision => ({
  id: row.id,
  revision: row.revision,
  content: row.content,
  sourceRunId: row.sourceRunId,
  sourceThreadId: row.sourceThreadId,
  createdAt: iso(row.createdAt),
});

function byDocument<T extends { documentId: string }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.documentId);
    if (list) list.push(row);
    else map.set(row.documentId, [row]);
  }
  return map;
}

/** Reads all Base memory of an organization. Run as the system: rows of every member are included. */
export async function readBaseMemory(
  prisma: PrismaClient,
  organizationId: string,
): Promise<BaseMemorySnapshot> {
  const inOrganization = { space: { organizationId } };
  const [notes, privateNotes, suggestions, entries] = await Promise.all([
    prisma.memoryDocument.findMany({ where: inOrganization, orderBy: { id: "asc" } }),
    prisma.memberMemoryDocument.findMany({ where: inOrganization, orderBy: { id: "asc" } }),
    prisma.memorySuggestion.findMany({ where: inOrganization, orderBy: { id: "asc" } }),
    readPilotEntries(prisma, organizationId),
  ]);
  const [revisions, privateRevisions] = await Promise.all([
    prisma.memoryRevision.findMany({
      where: { documentId: { in: notes.map(({ id }) => id) } },
      orderBy: [{ documentId: "asc" }, { revision: "asc" }],
    }),
    prisma.memberMemoryRevision.findMany({
      where: { documentId: { in: privateNotes.map(({ id }) => id) } },
      orderBy: [{ documentId: "asc" }, { revision: "asc" }, { createdAt: "asc" }],
    }),
  ]);
  const runIds = [...new Set(revisions.flatMap(({ sourceRunId }) => sourceRunId ?? []))];
  const runs = runIds.length
    ? await prisma.run.findMany({
        where: { id: { in: runIds } },
        select: { id: true, userId: true },
      })
    : [];
  const runAuthors = new Map(runs.map((run) => [run.id, run.userId]));
  const noteRevisions = byDocument(revisions);
  const privateNoteRevisions = byDocument(privateRevisions);
  return {
    version: 1,
    organizationId,
    notes: notes.map((note) => {
      const history = noteRevisions.get(note.id) ?? [];
      const revisionAuthors: Record<string, string> = {};
      for (const revision of history) {
        const author = revision.sourceRunId && runAuthors.get(revision.sourceRunId);
        if (author) revisionAuthors[revision.id] = author;
      }
      return {
        id: note.id,
        spaceId: note.spaceId,
        userId: note.userId,
        botId: note.botId,
        scope: note.scope,
        path: note.path,
        content: note.content,
        revision: note.revision,
        createdAt: iso(note.createdAt),
        updatedAt: iso(note.updatedAt),
        revisions: history.map(revisionRow),
        revisionAuthors,
      };
    }),
    privateNotes: privateNotes.map((note) => ({
      id: note.id,
      spaceId: note.spaceId,
      botId: note.botId,
      memberUserId: note.memberUserId,
      path: note.path,
      content: note.content,
      revision: note.revision,
      createdAt: iso(note.createdAt),
      updatedAt: iso(note.updatedAt),
      revisions: (privateNoteRevisions.get(note.id) ?? []).map(revisionRow),
    })),
    suggestions: suggestions.map((row) => ({
      id: row.id,
      spaceId: row.spaceId,
      botId: row.botId,
      proposerUserId: row.proposerUserId,
      sourceRunId: row.sourceRunId,
      sourceThreadId: row.sourceThreadId,
      content: row.content,
      status: row.status,
      reviewerUserId: row.reviewerUserId,
      reviewedAt: row.reviewedAt ? iso(row.reviewedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    entries,
  };
}

type NoteText = Pick<BaseNote, "content" | "createdAt" | "updatedAt" | "revisions">;

/** Every version of a note, oldest first, ending with its current text. */
export function noteHistory(
  note: NoteText,
): { id: string | null; content: string; createdAt: string }[] {
  const history: { id: string | null; content: string; createdAt: string }[] = note.revisions.map(
    ({ id, content, createdAt }) => ({ id, content, createdAt }),
  );
  const last = history.at(-1);
  // Seeded notes have no revision row, and a few older writes updated the text without one.
  if (!last) return [{ id: null, content: note.content, createdAt: note.createdAt }];
  if (last.content !== note.content)
    history.push({ id: null, content: note.content, createdAt: note.updatedAt });
  return history;
}

/** Counts the Base memory rows of an organization, read inside the caller's transaction. */
export async function countBaseMemory(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  organizationId: string,
) {
  const [row] = await db.$queryRaw<
    {
      notes: number;
      noteRevisions: number;
      privateNotes: number;
      privateNoteRevisions: number;
      suggestions: number;
      entries: number;
      entryRevisions: number;
    }[]
  >`
    WITH org_spaces AS (SELECT id FROM spaces WHERE "organizationId" = ${organizationId})
    SELECT
      (SELECT count(*)::int FROM memory_documents WHERE "spaceId" IN (SELECT id FROM org_spaces)) AS notes,
      (SELECT count(*)::int FROM memory_revisions r JOIN memory_documents d ON d.id = r."documentId"
        WHERE d."spaceId" IN (SELECT id FROM org_spaces)) AS "noteRevisions",
      (SELECT count(*)::int FROM member_memory_documents WHERE "spaceId" IN (SELECT id FROM org_spaces)) AS "privateNotes",
      (SELECT count(*)::int FROM member_memory_revisions r JOIN member_memory_documents d ON d.id = r."documentId"
        WHERE d."spaceId" IN (SELECT id FROM org_spaces)) AS "privateNoteRevisions",
      (SELECT count(*)::int FROM memory_suggestions WHERE "spaceId" IN (SELECT id FROM org_spaces)) AS suggestions,
      (SELECT count(*)::int FROM secondfire_pilot_memory_entries WHERE space_id IN (SELECT id FROM org_spaces)) AS entries,
      (SELECT count(*)::int FROM secondfire_pilot_memory_revisions r JOIN secondfire_pilot_memory_entries e ON e.id = r.entry_id
        WHERE e.space_id IN (SELECT id FROM org_spaces)) AS "entryRevisions"
  `;
  if (!row) throw new Error("Missing Base memory counts");
  return row;
}

export function snapshotCounts(snapshot: BaseMemorySnapshot) {
  const sum = (rows: { revisions: unknown[] }[]) =>
    rows.reduce((total, row) => total + row.revisions.length, 0);
  return {
    notes: snapshot.notes.length,
    noteRevisions: sum(snapshot.notes),
    privateNotes: snapshot.privateNotes.length,
    privateNoteRevisions: sum(snapshot.privateNotes),
    suggestions: snapshot.suggestions.length,
    entries: snapshot.entries.length,
    entryRevisions: sum(snapshot.entries),
  };
}

export const emptyBaseCounts = {
  notes: 0,
  noteRevisions: 0,
  privateNotes: 0,
  privateNoteRevisions: 0,
  suggestions: 0,
  entries: 0,
  entryRevisions: 0,
};

export async function deleteBaseMemory(tx: Prisma.TransactionClient, snapshot: BaseMemorySnapshot) {
  await tx.memoryDocument.deleteMany({ where: { id: { in: snapshot.notes.map(({ id }) => id) } } });
  await tx.memberMemoryDocument.deleteMany({
    where: { id: { in: snapshot.privateNotes.map(({ id }) => id) } },
  });
  await tx.memorySuggestion.deleteMany({
    where: { id: { in: snapshot.suggestions.map(({ id }) => id) } },
  });
  await deletePilotEntries(
    tx,
    snapshot.entries.map(({ id }) => id),
  );
}

/** Writes a snapshot into Base, keeping its ids, authors and dates. */
export async function writeBaseMemory(
  prisma: PrismaClient,
  tx: Prisma.TransactionClient,
  snapshot: BaseMemorySnapshot,
) {
  for (const note of snapshot.notes) {
    await tx.memoryDocument.create({
      data: {
        id: note.id,
        spaceId: note.spaceId,
        userId: note.userId,
        botId: note.botId,
        scope: note.scope,
        path: note.path,
        content: note.content,
        revision: note.revision,
        createdAt: new Date(note.createdAt),
        updatedAt: new Date(note.updatedAt),
      },
    });
    for (const revision of note.revisions)
      await tx.memoryRevision.create({
        data: { ...revision, documentId: note.id, createdAt: new Date(revision.createdAt) },
      });
  }
  for (const note of snapshot.privateNotes) {
    await tx.memberMemoryDocument.create({
      data: {
        id: note.id,
        spaceId: note.spaceId,
        botId: note.botId,
        memberUserId: note.memberUserId,
        path: note.path,
        content: note.content,
        revision: note.revision,
        createdAt: new Date(note.createdAt),
        updatedAt: new Date(note.updatedAt),
      },
    });
    for (const revision of note.revisions)
      await tx.memberMemoryRevision.create({
        data: { ...revision, documentId: note.id, createdAt: new Date(revision.createdAt) },
      });
  }
  for (const row of snapshot.suggestions)
    await tx.memorySuggestion.create({
      data: {
        ...row,
        reviewedAt: row.reviewedAt ? new Date(row.reviewedAt) : null,
        createdAt: new Date(row.createdAt),
        updatedAt: new Date(row.updatedAt),
      },
    });
  await writePilotEntries(prisma, tx, snapshot.entries);
}
