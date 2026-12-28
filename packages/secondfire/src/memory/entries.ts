import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@secondfire/db";
import { lockOwner } from "@secondfire/db";
import * as z from "zod";
import { chatContent } from "../chat/content.js";
import { textBody, title } from "../chat/schemas.js";
import type { PilotActor } from "../data-levels.js";
import { found, PilotPermissionError } from "../permission-error.js";

type Connection = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type State = "active" | "review" | "archived";
export type Entry = {
  id: string;
  revisionId: string;
  revision: number;
  title: string;
  body: string;
  kind: "sheet" | "rule";
  exceptionOf: string | null;
  state: State;
  canEdit: boolean;
};

export const entryBody = z.object({ title, body: textBody });
export type EntryBody = z.infer<typeof entryBody>;

export function memoryTransaction<T>(
  prisma: PrismaClient,
  actor: PilotActor,
  fn: (tx: Connection) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, actor.spaceId, "secondfire-memory");
    return fn(tx);
  });
}

export async function assertMemoryMember(db: Connection, actor: PilotActor) {
  const [row] = await db.$queryRaw<{ allowed: boolean }[]>`
    SELECT secondfire_pilot_insider(${actor.spaceId}) AS allowed
  `;
  if (!row?.allowed)
    throw new PilotPermissionError("FORBIDDEN", "La memoria è riservata allo spazio.");
}

export function openEntries(prisma: PrismaClient, actor: PilotActor, entries: Entry[]) {
  const cipher = chatContent(prisma, actor);
  return Promise.all(
    entries.map(async (entry) => ({
      ...entry,
      body: await cipher.open(
        "koala_pilot_memory_revisions",
        entry.revisionId,
        entry.id,
        entry.body,
      ),
    })),
  );
}

export function currentEntries(db: Connection, id?: string) {
  return db.$queryRaw<Entry[]>`
    SELECT id, revision_id AS "revisionId", revision, title, body, kind, exception_of AS "exceptionOf",
      state, (COALESCE(author_id = secondfire_pilot_actor_user(), false) OR secondfire_pilot_manages(space_id)) AS "canEdit"
    FROM secondfire_pilot_memory_current
    WHERE (${id ?? null}::uuid IS NULL OR id = ${id ?? null}::uuid)
    ORDER BY created_at DESC, revision_id LIMIT 200
  `;
}

export function entryHistory(db: Connection, id: string, revision?: number) {
  return db.$queryRaw<Entry[]>`
    SELECT e.id, r.id AS "revisionId", r.revision, r.title, r.body, e.kind, e.exception_of AS "exceptionOf",
      r.state, (COALESCE(e.author_id = secondfire_pilot_actor_user(), false) OR secondfire_pilot_manages(e.space_id)) AS "canEdit"
    FROM secondfire_pilot_memory_entries e JOIN secondfire_pilot_memory_revisions r ON r.entry_id = e.id
    WHERE e.id = ${id}::uuid AND (${revision ?? null}::integer IS NULL OR r.revision = ${revision ?? null})
    ORDER BY r.revision DESC LIMIT 200
  `;
}

export async function appendRevision(
  prisma: PrismaClient,
  db: Connection,
  actor: PilotActor,
  id: string,
  revision: number,
  input: EntryBody,
  state: State = "active",
) {
  const revisionId = randomUUID();
  const sealed = await chatContent(prisma, actor).seal(
    "koala_pilot_memory_revisions",
    revisionId,
    id,
    input.body,
  );
  await db.$executeRaw`
    INSERT INTO secondfire_pilot_memory_revisions (id, entry_id, revision, title, body, state, editor_id)
    VALUES (${revisionId}::uuid, ${id}::uuid, ${revision}, ${input.title}, ${sealed}, ${state}, ${actor.userId})
  `;
  return { id, revisionId, revision };
}

export async function createEntry(
  prisma: PrismaClient,
  db: Connection,
  actor: PilotActor,
  input: EntryBody & { kind: Entry["kind"]; exceptionOf?: string },
) {
  const id = randomUUID();
  await db.$executeRaw`
    INSERT INTO secondfire_pilot_memory_entries (id, space_id, author_id, kind, exception_of)
    VALUES (${id}::uuid, ${actor.spaceId}, ${actor.userId}, ${input.kind}, ${input.exceptionOf ?? null}::uuid)
  `;
  return appendRevision(prisma, db, actor, id, 1, input);
}

export async function editableEntry(db: Connection, id: string, expected: number) {
  const current = found((await currentEntries(db, id))[0]);
  if (!current.canEdit)
    throw new PilotPermissionError("FORBIDDEN", "Non puoi modificare questa voce.");
  if (current.revision !== expected)
    throw new PilotPermissionError("CONFLICT", "La voce è cambiata. Riaprila prima di salvare.");
  return current;
}

export async function readMemoryRules(prisma: PrismaClient, actor: PilotActor) {
  const entries = await prisma.$queryRaw<Entry[]>`
    SELECT id, revision_id AS "revisionId", title, body
    FROM secondfire_pilot_memory_current
    WHERE kind = 'rule' AND state = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM secondfire_pilot_memory_current own
        WHERE own.exception_of = secondfire_pilot_memory_current.id AND own.state = 'active'
      )
    ORDER BY created_at DESC, revision_id LIMIT 30
  `;
  return (await openEntries(prisma, actor, entries))
    .map(({ title, body }) => `${title}\n${body}`)
    .join("\n\n");
}
