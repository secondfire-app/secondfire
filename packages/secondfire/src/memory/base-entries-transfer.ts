import type { Prisma, PrismaClient } from "@secondfire/db";
import { chatContent } from "../chat/content.js";
import type { Entry } from "./entries.js";

type Database = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
const revisionsTable = "koala_pilot_memory_revisions";

export type PilotEntrySnapshot = {
  id: string;
  spaceId: string;
  authorId: string | null;
  kind: Entry["kind"];
  exceptionOf: string | null;
  revisions: {
    id: string;
    revision: number;
    title: string;
    body: string;
    state: Entry["state"];
    editorId: string | null;
    createdAt: string;
  }[];
};

/** Reads the organization's sheets, rules and exceptions with every revision, decrypted. */
export async function readPilotEntries(
  prisma: PrismaClient,
  organizationId: string,
): Promise<PilotEntrySnapshot[]> {
  const rows = await prisma.$queryRaw<
    {
      id: string;
      space_id: string;
      author_id: string | null;
      kind: Entry["kind"];
      exception_of: string | null;
      revision_id: string;
      revision: number;
      title: string;
      body: string;
      state: Entry["state"];
      editor_id: string | null;
      created_at: Date;
    }[]
  >`
    SELECT e.id::text, e.space_id, e.author_id, e.kind, e.exception_of::text,
      r.id::text AS revision_id, r.revision, r.title, r.body, r.state, r.editor_id, r.created_at
    FROM secondfire_pilot_memory_entries e
    JOIN spaces s ON s.id = e.space_id AND s."organizationId" = ${organizationId}
    JOIN secondfire_pilot_memory_revisions r ON r.entry_id = e.id
    ORDER BY e.exception_of NULLS FIRST, e.id, r.revision
  `;
  const entries = new Map<string, PilotEntrySnapshot>();
  for (const row of rows) {
    const cipher = chatContent(prisma, { spaceId: row.space_id, userId: "" });
    let entry = entries.get(row.id);
    if (!entry) {
      entry = {
        id: row.id,
        spaceId: row.space_id,
        authorId: row.author_id,
        kind: row.kind,
        exceptionOf: row.exception_of,
        revisions: [],
      };
      entries.set(row.id, entry);
    }
    entry.revisions.push({
      id: row.revision_id,
      revision: row.revision,
      title: row.title,
      body: await cipher.open(revisionsTable, row.revision_id, row.id, row.body),
      state: row.state,
      editorId: row.editor_id,
      createdAt: row.created_at.toISOString(),
    });
  }
  return [...entries.values()];
}

/** Writes entries back with their revisions, sealed again with each space's current key. */
export async function writePilotEntries(
  prisma: PrismaClient,
  tx: Database,
  entries: PilotEntrySnapshot[],
) {
  const ordered = [
    ...entries.filter(({ exceptionOf }) => !exceptionOf),
    ...entries.filter(({ exceptionOf }) => exceptionOf),
  ];
  for (const entry of ordered) {
    await tx.$executeRaw`
      INSERT INTO secondfire_pilot_memory_entries (id, space_id, author_id, kind, exception_of)
      VALUES (${entry.id}::uuid, ${entry.spaceId}, ${entry.authorId}, ${entry.kind}, ${entry.exceptionOf}::uuid)
    `;
    const cipher = chatContent(prisma, { spaceId: entry.spaceId, userId: "" });
    for (const revision of entry.revisions) {
      const body = await cipher.seal(revisionsTable, revision.id, entry.id, revision.body);
      await tx.$executeRaw`
        INSERT INTO secondfire_pilot_memory_revisions (id, entry_id, revision, title, body, state, editor_id, created_at)
        VALUES (${revision.id}::uuid, ${entry.id}::uuid, ${revision.revision}, ${revision.title}, ${body},
          ${revision.state}, ${revision.editorId}, ${revision.createdAt}::timestamptz)
      `;
    }
  }
}

/** Removes migrated entries. Writer receipts stay, so a message already handled is not handled again. */
export async function deletePilotEntries(tx: Database, ids: string[]) {
  if (!ids.length) return;
  await tx.$executeRaw`
    UPDATE secondfire_pilot_memory_receipts SET revision_id = NULL
    WHERE revision_id IN (SELECT id FROM secondfire_pilot_memory_revisions WHERE entry_id = ANY(${ids}::uuid[]))
  `;
  await tx.$executeRaw`DELETE FROM secondfire_pilot_memory_entries WHERE id = ANY(${ids}::uuid[])`;
}
