import { randomUUID } from "node:crypto";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";

/**
 * Koala fork, memoria fase 2 blocco A: clients and practices (pratiche).
 *
 * Every function runs in the caller's database context. Row-level security decides what a
 * person or a background job sees (`koala_visible_practices()`); these functions never widen it.
 */
type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "$transaction">;
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
export type KoalaPracticeScope = { spaceId: string; userId: string };

export const KOALA_PRACTICE_ROLES = ["member", "guest", "consultant"] as const;
/** Koala fork, progetti (21/11/2026): a practice is a project; its stage. */
export const KOALA_PROJECT_STAGES = ["todo", "in_progress", "done"] as const;
export type KoalaProjectStage = (typeof KOALA_PROJECT_STAGES)[number];
export type KoalaPracticeRole = (typeof KOALA_PRACTICE_ROLES)[number];
export const KOALA_PRACTICE_NAME_MAX = 200;
const DUE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A due date as the database keeps it: YYYY-MM-DD of a real day, or null. */
export function koalaDueDate(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === "") return null;
  const day = new Date(`${value}T00:00:00Z`);
  if (
    !DUE_DATE.test(value) ||
    Number.isNaN(day.getTime()) ||
    day.toISOString().slice(0, 10) !== value
  )
    throw new KoalaPracticeError("BAD_REQUEST", "Scadenza non valida");
  return value;
}

export class KoalaPracticeError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "FORBIDDEN" | "BAD_REQUEST",
    message: string,
    /**
     * The database refused the write (row security, a check, a trigger): the row may be missing
     * or out of the person's reach, and the API answers it like a missing one (sicurezza fra
     * spazi, 21/11/2026). A refusal to who sees the project and may not manage it leaves it false.
     */
    readonly refusedWrite = false,
  ) {
    super(message);
  }
}

export type KoalaPracticeMember = {
  userId: string;
  name: string;
  role: KoalaPracticeRole;
  addedAt: Date;
};
export type KoalaPracticeView = {
  id: string;
  /** Koala fork, progetti: a project may have no client. */
  clientId: string | null;
  clientName: string | null;
  title: string;
  status: "open" | "archived";
  stage: KoalaProjectStage;
  /** YYYY-MM-DD, or null without a due date. */
  dueDate: string | null;
  doneAt: Date | null;
  deletedAt: Date | null;
  /** The project's folder in the space memory, such as `progetti/sito-web`. */
  memoryFolder: string;
  createdAt: Date;
  archivedAt: Date | null;
  canManage: boolean;
  /** Owner or administrator: may delete, restore and see «Eliminati di recente». */
  canDelete: boolean;
  members: KoalaPracticeMember[];
};

type PracticeRow = {
  id: string;
  spaceId: string;
  clientId: string | null;
  clientName: string | null;
  title: string;
  status: "open" | "archived";
  stage: KoalaProjectStage;
  dueDate: string | null;
  doneAt: Date | null;
  deletedAt: Date | null;
  memoryFolder: string | null;
  createdAt: Date;
  archivedAt: Date | null;
  canManage: boolean;
  canDelete: boolean;
};

function cleanName(value: string, label: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || text.length > KOALA_PRACTICE_NAME_MAX)
    throw new KoalaPracticeError(
      "BAD_REQUEST",
      `${label}: da 1 a ${KOALA_PRACTICE_NAME_MAX} caratteri`,
    );
  return text;
}

/** RLS reports a refused write as an error; a missing row reads as nothing. Both say the same. */
function refused(error: unknown): never {
  const code = (error as { code?: string; meta?: { code?: string } })?.meta?.code ?? "";
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|42501|23514|koala practice/i.test(`${code} ${message}`))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso", true);
  throw error;
}

/** A memory folder from a project name: `progetti/sito-web`. */
export function koalaProjectFolder(title: string, taken: ReadonlySet<string> = new Set()) {
  const slug =
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "progetto";
  for (let n = 1; ; n += 1) {
    const folder = `progetti/${n === 1 ? slug : `${slug}-${n}`}`;
    if (!taken.has(folder)) return folder;
  }
}

async function openPractice(db: Tx, row: PracticeRow, members: KoalaPracticeMember[]) {
  const title = await koalaText(db, "koala_practices", row.id, row.spaceId).open(
    "title",
    row.title,
  );
  return {
    id: row.id,
    clientId: row.clientId,
    clientName:
      row.clientId && row.clientName !== null
        ? await koalaText(db, "koala_clients", row.clientId, row.spaceId).open(
            "name",
            row.clientName,
          )
        : null,
    title,
    status: row.status,
    stage: row.stage,
    dueDate: row.dueDate,
    doneAt: row.doneAt,
    deletedAt: row.deletedAt,
    memoryFolder: row.memoryFolder
      ? await koalaText(db, "koala_practices", row.id, row.spaceId).open(
          "memoryFolder",
          row.memoryFolder,
        )
      : koalaProjectFolder(title),
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    canManage: row.canManage,
    canDelete: row.canDelete,
    members,
  } satisfies KoalaPracticeView;
}

async function membersOf(db: Tx, practiceIds: string[]) {
  if (!practiceIds.length) return new Map<string, KoalaPracticeMember[]>();
  // Names come from the account; the barrier on practice members already limits the rows.
  const rows = await db.$queryRaw<Array<KoalaPracticeMember & { practiceId: string }>>`
    SELECT pm."practiceId", pm."userId", COALESCE(NULLIF(btrim(u.name), ''), 'Persona') AS name,
      pm.role, pm."createdAt" AS "addedAt"
    FROM koala_practice_members pm JOIN "user" u ON u.id = pm."userId"
    WHERE pm."practiceId" IN (${Sql.join(practiceIds)}) AND pm."removedAt" IS NULL
    ORDER BY pm."createdAt", pm.id`;
  const byPractice = new Map<string, KoalaPracticeMember[]>();
  for (const { practiceId, ...member } of rows)
    byPractice.set(practiceId, [...(byPractice.get(practiceId) ?? []), member]);
  return byPractice;
}

// Koala fork, progetti: the client is optional, so it joins on the side.
const PRACTICE_SELECT = Sql.sql`SELECT p.id, p."spaceId", p."clientId", c.name AS "clientName", p.title,
    p.status, p.stage, to_char(p."dueDate", 'YYYY-MM-DD') AS "dueDate", p."doneAt", p."deletedAt",
    p."memoryFolder", p."createdAt", p."archivedAt", koala_practice_can_manage(p.id) AS "canManage",
    (koala_practice_person_request() AND koala_practice_space_manager(p."spaceId")) AS "canDelete"
  FROM koala_practices p LEFT JOIN koala_clients c ON c.id = p."clientId" AND c."spaceId" = p."spaceId"`;

/**
 * The practices this context may see, newest first. Archived ones only when asked; deleted ones
 * («Eliminati di recente») only when asked, and then only those.
 */
export async function listKoalaPractices(
  db: Tx,
  scope: KoalaPracticeScope,
  options: { includeArchived?: boolean; deleted?: boolean } = {},
): Promise<KoalaPracticeView[]> {
  const rows = await db.$queryRaw<PracticeRow[]>`${PRACTICE_SELECT}
    WHERE p."spaceId" = ${scope.spaceId}
      AND ${options.deleted ? Sql.sql`p."deletedAt" IS NOT NULL` : Sql.sql`p."deletedAt" IS NULL`}
      ${options.includeArchived || options.deleted ? Sql.empty : Sql.sql`AND p.status = 'open'`}
    ORDER BY p."createdAt" DESC, p.id DESC LIMIT 500`;
  const members = await membersOf(
    db,
    rows.map((row) => row.id),
  );
  return Promise.all(rows.map((row) => openPractice(db, row, members.get(row.id) ?? [])));
}

export async function getKoalaPractice(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  options: { includeDeleted?: boolean } = {},
): Promise<KoalaPracticeView | null> {
  const [row] = await db.$queryRaw<PracticeRow[]>`${PRACTICE_SELECT}
    WHERE p."spaceId" = ${scope.spaceId} AND p.id = ${practiceId}
      ${options.includeDeleted ? Sql.empty : Sql.sql`AND p."deletedAt" IS NULL`}`;
  if (!row) return null;
  return openPractice(db, row, (await membersOf(db, [row.id])).get(row.id) ?? []);
}

export async function requirePractice(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  options: { includeDeleted?: boolean } = {},
) {
  const practice = await getKoalaPractice(db, scope, practiceId, options);
  if (!practice) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
  return practice;
}

/** Memory folders already used in the space, also of projects the person does not see. */
async function takenFolders(db: Db, spaceId: string) {
  const rows = await runAsSystem(
    "koala projects: memory folders already used in the space",
    () => db.$queryRaw<Array<{ id: string; title: string; memoryFolder: string | null }>>`
      SELECT id, title, "memoryFolder" FROM koala_practices WHERE "spaceId" = ${spaceId}`,
  );
  const taken = new Set<string>();
  for (const row of rows) {
    const text = koalaText(db, "koala_practices", row.id, spaceId);
    taken.add(
      row.memoryFolder
        ? await text.open("memoryFolder", row.memoryFolder)
        : koalaProjectFolder(await text.open("title", row.title)),
    );
  }
  return taken;
}

export type KoalaProjectCreateInput = {
  title: string;
  clientId?: string;
  clientName?: string;
  stage?: KoalaProjectStage;
  dueDate?: string | null;
};

/**
 * Opens a project (practice), for a client or for none: an existing client the person sees, or a
 * new one by name. The person who opens it is assigned to it by the database.
 */
export async function createKoalaPractice(
  db: Db,
  scope: KoalaPracticeScope,
  input: KoalaProjectCreateInput,
): Promise<KoalaPracticeView> {
  const title = cleanName(input.title, "Nome del progetto");
  if (input.clientId && input.clientName)
    throw new KoalaPracticeError("BAD_REQUEST", "Indica un cliente solo");
  const stage = input.stage ?? "todo";
  if (!KOALA_PROJECT_STAGES.includes(stage))
    throw new KoalaPracticeError("BAD_REQUEST", "Stato non valido");
  const dueDate = koalaDueDate(input.dueDate);
  const folder = koalaProjectFolder(title, await takenFolders(db, scope.spaceId));
  return db.$transaction(async (tx) => {
    let clientId = input.clientId ?? null;
    try {
      if (!clientId && input.clientName) {
        clientId = randomUUID();
        const name = cleanName(input.clientName ?? "", "Nome del cliente");
        await tx.$executeRaw`INSERT INTO koala_clients (id, "spaceId", name, "createdByUserId")
          VALUES (${clientId}, ${scope.spaceId},
            ${await koalaText(tx, "koala_clients", clientId, scope.spaceId).seal("name", name)},
            ${scope.userId})`;
      }
      const id = randomUUID();
      const text = koalaText(tx, "koala_practices", id, scope.spaceId);
      // No RETURNING: the creator becomes visible only once the trigger assigns them.
      await tx.$executeRaw`INSERT INTO koala_practices
          (id, "spaceId", "clientId", title, stage, "dueDate", "memoryFolder", "createdByUserId")
        VALUES (${id}, ${scope.spaceId}, ${clientId}, ${await text.seal("title", title)}, ${stage},
          ${dueDate}::date, ${await text.seal("memoryFolder", folder)}, ${scope.userId})`;
      return requirePractice(tx, scope, id);
    } catch (error) {
      if (error instanceof KoalaPracticeError) throw error;
      return refused(error);
    }
  });
}

/** Assign a company person, or invite a guest or a consultant. The database checks who they are. */
export function addKoalaPracticePerson(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; userId: string; role: KoalaPracticeRole },
): Promise<KoalaPracticeView> {
  if (!KOALA_PRACTICE_ROLES.includes(input.role))
    throw new KoalaPracticeError("BAD_REQUEST", "Ruolo non valido");
  return db.$transaction(async (tx) => {
    const practice = await requirePractice(tx, scope, input.practiceId);
    if (!practice.canManage) throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    if (practice.status === "archived")
      throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_members
          (id, "spaceId", "practiceId", "userId", role, "addedByUserId")
        VALUES (${randomUUID()}, ${scope.spaceId}, ${input.practiceId}, ${input.userId},
          ${input.role}, ${scope.userId})
        ON CONFLICT ("practiceId", "userId") WHERE "removedAt" IS NULL DO NOTHING`;
    } catch (error) {
      return refused(error);
    }
    return requirePractice(tx, scope, input.practiceId);
  });
}

/** Removal keeps the row with its date: who was on a practice stays readable. */
export function removeKoalaPracticePerson(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; userId: string },
): Promise<KoalaPracticeView> {
  return db.$transaction(async (tx) => {
    const practice = await requirePractice(tx, scope, input.practiceId);
    if (!practice.canManage) throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    try {
      await tx.$executeRaw`UPDATE koala_practice_members SET "removedAt" = CURRENT_TIMESTAMP
        WHERE "practiceId" = ${input.practiceId} AND "userId" = ${input.userId} AND "removedAt" IS NULL`;
    } catch (error) {
      return refused(error);
    }
    // A manager who removed themselves may no longer see it.
    return (
      (await getKoalaPractice(tx, scope, input.practiceId)) ?? { ...practice, canManage: false }
    );
  });
}

/** Archive or reopen. Nothing in the practice is deleted. */
export function setKoalaPracticeArchived(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; archived: boolean },
): Promise<KoalaPracticeView> {
  return db.$transaction(async (tx) => {
    const practice = await requirePractice(tx, scope, input.practiceId);
    if (!practice.canManage) throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    try {
      await tx.$executeRaw`UPDATE koala_practices SET
          status = ${input.archived ? "archived" : "open"},
          "archivedAt" = ${input.archived ? Sql.sql`CURRENT_TIMESTAMP` : Sql.sql`NULL`},
          "archivedByUserId" = ${input.archived ? scope.userId : null}
        WHERE id = ${input.practiceId} AND "spaceId" = ${scope.spaceId}`;
    } catch (error) {
      return refused(error);
    }
    return requirePractice(tx, scope, input.practiceId);
  });
}

/** Give a chat or a routine to a practice: its agent work then sees that practice, and only it. */
export function bindKoalaPracticeWork(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; threadId?: string; routineId?: string },
): Promise<void> {
  if (Number(Boolean(input.threadId)) + Number(Boolean(input.routineId)) !== 1)
    throw new KoalaPracticeError("BAD_REQUEST", "Indica una chat oppure una routine");
  return db.$transaction(async (tx) => {
    const practice = await requirePractice(tx, scope, input.practiceId);
    if (!practice.canManage || practice.status === "archived")
      throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_work
          (id, "spaceId", "practiceId", "threadId", "routineId", "createdByUserId")
        SELECT ${randomUUID()}, ${scope.spaceId}, ${input.practiceId}, ${input.threadId ?? null},
          ${input.routineId ?? null}, ${scope.userId}
        WHERE NOT EXISTS (SELECT 1 FROM koala_practice_work w WHERE w."practiceId" = ${input.practiceId}
          AND w."removedAt" IS NULL
          AND w."threadId" IS NOT DISTINCT FROM ${input.threadId ?? null}
          AND w."routineId" IS NOT DISTINCT FROM ${input.routineId ?? null})`;
    } catch (error) {
      return refused(error);
    }
  });
}

/**
 * The practices a background job may see: those given to its chat or routine, and for a
 * helper those of the run that delegated it. Read with one narrow system query; the job then
 * runs with exactly this list (none when empty).
 */
export async function koalaWorkPractices(
  db: Pick<PrismaClient, "$queryRaw">,
  work: { runId?: string; routineId?: string; threadId?: string },
): Promise<string[]> {
  const rows = await runAsSystem(
    "koala practices: scope of background work",
    () => db.$queryRaw<Array<{ practiceId: string }>>`
      WITH RECURSIVE chain AS (
        SELECT r.id, r."threadId", r."routineId", r."delegatedFromRunId", r."spaceId", 0 AS depth
          FROM runs r WHERE r.id = ${work.runId ?? null}
        UNION ALL
        SELECT parent.id, parent."threadId", parent."routineId", parent."delegatedFromRunId", parent."spaceId", chain.depth + 1
          FROM runs parent JOIN chain ON parent.id = chain."delegatedFromRunId"
          WHERE chain.depth < 16 AND parent."spaceId" = chain."spaceId"
      ), sources AS (
        SELECT "threadId", "routineId", "spaceId" FROM chain
        UNION ALL SELECT t.id, NULL, t."spaceId" FROM threads t WHERE t.id = ${work.threadId ?? null}
        UNION ALL SELECT NULL, ro.id, ro."spaceId" FROM routines ro WHERE ro.id = ${work.routineId ?? null}
      )
      SELECT DISTINCT w."practiceId" FROM koala_practice_work w
        JOIN koala_practices p ON p.id = w."practiceId" AND p.status = 'open' AND p."deletedAt" IS NULL
        JOIN sources s ON s."spaceId" = w."spaceId"
          AND (w."threadId" = s."threadId" OR w."routineId" = s."routineId")
      WHERE w."removedAt" IS NULL
      ORDER BY 1`,
  );
  return rows.map((row) => row.practiceId);
}

export type KoalaPracticeCandidate = {
  userId: string;
  name: string;
  role: KoalaPracticeRole;
};

/**
 * People a practice manager may add: the company's people and guests, and its consultants.
 * Read narrowly as the system after the manager check, since consultant assignments are
 * otherwise readable only by the owner.
 */
export async function koalaPracticeCandidates(
  db: Db,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaPracticeCandidate[]> {
  const practice = await requirePractice(db, scope, practiceId);
  if (!practice.canManage) throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  const taken = new Set(practice.members.map((member) => member.userId));
  const rows = await runAsSystem(
    "koala practices: people a manager may add",
    () => db.$queryRaw<KoalaPracticeCandidate[]>`
      SELECT s."userId", COALESCE(NULLIF(btrim(u.name), ''), 'Persona') AS name,
        CASE WHEN 'guest' = ANY(regexp_split_to_array(s.role, '\\s*,\\s*'))
          OR 'guest' = ANY(regexp_split_to_array(m.role, '\\s*,\\s*')) THEN 'guest' ELSE 'member' END AS role
      FROM space_members s
        JOIN member m ON m."organizationId" = s."organizationId" AND m."userId" = s."userId"
        JOIN "user" u ON u.id = s."userId"
      WHERE s."spaceId" = ${scope.spaceId}
      UNION ALL
      SELECT a."consultantId", COALESCE(NULLIF(btrim(u.name), ''), 'Consulente'), 'consultant'
      FROM koala_consultant_assignments a JOIN "user" u ON u.id = a."consultantId"
      WHERE a."spaceId" = ${scope.spaceId} AND a."removedAt" IS NULL
      ORDER BY 2, 1`,
  );
  return rows.filter((row) => !taken.has(row.userId));
}
