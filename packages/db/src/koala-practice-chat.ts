import { randomUUID } from "node:crypto";
import type { KoalaDataLevel } from "@rakazo/contracts";
import { koalaDataLevel } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { Prisma as Sql } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { koalaText } from "./encryption/koala-text.js";
import type { KoalaPracticeScope } from "./koala-practices.js";
import { KoalaPracticeError } from "./koala-practices.js";

/**
 * Koala fork, chat di pratica (20/11/2026), blocco A: the dedicated chat of a practice between
 * the company and the consultant invited to it. Every function runs in the caller's database
 * context and first asks the database whether this person sees the chat
 * (`koala_practice_chat_visible()`): a practice of another company, another space or one the
 * person was not invited to answers as missing, even with its id. A consultant enters with the
 * company's space and their own user; the database checks their invitation and assignment.
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
type Db = Tx & Pick<PrismaClient, "$transaction">;

export type KoalaChatSide = "company" | "consultant";
export const KOALA_REQUEST_STATUSES = ["open", "waiting", "done"] as const;
export type KoalaRequestStatus = (typeof KOALA_REQUEST_STATUSES)[number];
export const KOALA_PRACTICE_CHAT_LIMITS = { text: 4_000, title: 300, page: 200 } as const;

export type KoalaPracticeChatPerson = { userId: string; name: string; side: KoalaChatSide };
export type KoalaPracticeChatView = {
  practiceId: string;
  spaceId: string;
  title: string;
  clientName: string;
  status: "open" | "archived";
  /** The side the caller writes from. */
  side: KoalaChatSide;
  people: KoalaPracticeChatPerson[];
  openRequests: number;
  lastMessageAt: Date | null;
  canManage: boolean;
  /** Blocco B: the practice's agent, as the chat shows it. */
  agent: { name: string; color: string | null; koalaAppearance: unknown } | null;
};
export type KoalaPracticeMessageView = {
  id: string;
  kind: "person" | "agent";
  side: KoalaChatSide;
  authorUserId: string | null;
  authorName: string;
  agentName: string | null;
  text: string;
  replyToId: string | null;
  citations: string[];
  document: {
    sourceId: string;
    versionId: string;
    fileName: string;
    version: number;
    /** Livelli: the level of that version's file; none chosen is Privato. */
    level: KoalaDataLevel;
  } | null;
  createdAt: Date;
  mine: boolean;
};
export type KoalaPracticeRequestView = {
  id: string;
  title: string;
  side: KoalaChatSide;
  status: KoalaRequestStatus;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
  updatedByName: string | null;
};

const missing = () => new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
const clean = (value: string, max: number, label: string) => {
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text || text.length > max)
    throw new KoalaPracticeError("BAD_REQUEST", `${label}: da 1 a ${max} caratteri`);
  return text;
};
/** RLS reports a refused write as an error: the same answer as a missing practice. */
function refused(error: unknown): never {
  if (error instanceof KoalaPracticeError) throw error;
  const code = (error as { meta?: { code?: string } })?.meta?.code ?? "";
  const message = error instanceof Error ? error.message : String(error);
  if (/row-level security|42501|23514|23503|koala practice/i.test(`${code} ${message}`))
    throw new KoalaPracticeError("FORBIDDEN", "Non permesso");
  throw error;
}

type ChatRow = {
  practiceId: string;
  spaceId: string;
  clientId: string;
  title: string;
  clientName: string;
  status: "open" | "archived";
  consultant: boolean;
  openRequests: number;
  lastMessageAt: Date | null;
  canManage: boolean;
  agent: KoalaPracticeChatView["agent"];
};
const CHAT_SELECT = Sql.sql`SELECT p.id AS "practiceId", p."spaceId", p."clientId", p.title,
    c.name AS "clientName", p.status, koala_practice_chat_consultant(p.id) AS consultant,
    (SELECT count(*)::int FROM koala_practice_requests r
      WHERE r."practiceId" = p.id AND r.status <> 'done') AS "openRequests",
    (SELECT max(m."createdAt") FROM koala_practice_messages m WHERE m."practiceId" = p.id) AS "lastMessageAt",
    koala_practice_can_manage(p.id) AS "canManage",
    (SELECT to_jsonb(card) FROM koala_practice_chat_agent_card(p.id) card) AS agent
  FROM koala_practices p JOIN koala_clients c ON c.id = p."clientId" AND c."spaceId" = p."spaceId"
  WHERE p.id IN (SELECT koala_practice_chat_visible())`;

async function chatPeople(db: Tx, practiceIds: string[]) {
  if (!practiceIds.length) return new Map<string, KoalaPracticeChatPerson[]>();
  const rows = await db.$queryRaw<Array<KoalaPracticeChatPerson & { practiceId: string }>>`
    SELECT pm."practiceId", pm."userId", COALESCE(NULLIF(btrim(u.name), ''), 'Persona') AS name,
      CASE pm.role WHEN 'consultant' THEN 'consultant' ELSE 'company' END AS side
    FROM koala_practice_members pm JOIN "user" u ON u.id = pm."userId"
    WHERE pm."practiceId" IN (${Sql.join(practiceIds)}) AND pm."removedAt" IS NULL
      AND pm.role IN ('member', 'consultant')
    ORDER BY pm."createdAt", pm.id`;
  const byPractice = new Map<string, KoalaPracticeChatPerson[]>();
  for (const { practiceId, ...person } of rows)
    byPractice.set(practiceId, [...(byPractice.get(practiceId) ?? []), person]);
  return byPractice;
}

async function openChats(db: Tx, rows: ChatRow[]): Promise<KoalaPracticeChatView[]> {
  const people = await chatPeople(
    db,
    rows.map((row) => row.practiceId),
  );
  return Promise.all(
    rows.map(async (row) => ({
      practiceId: row.practiceId,
      spaceId: row.spaceId,
      title: await koalaText(db, "koala_practices", row.practiceId, row.spaceId).open(
        "title",
        row.title,
      ),
      clientName: await koalaText(db, "koala_clients", row.clientId, row.spaceId).open(
        "name",
        row.clientName,
      ),
      status: row.status,
      side: row.consultant ? ("consultant" as const) : ("company" as const),
      people: people.get(row.practiceId) ?? [],
      openRequests: row.openRequests,
      lastMessageAt: row.lastMessageAt,
      canManage: row.canManage,
      agent: row.agent
        ? {
            name: row.agent.name,
            color: row.agent.color ?? null,
            koalaAppearance: row.agent.koalaAppearance ?? null,
          }
        : null,
    })),
  );
}

/** The practice chats this person sees in the context's space, most recent first. */
export async function listKoalaPracticeChats(
  db: Tx,
  scope: KoalaPracticeScope,
): Promise<KoalaPracticeChatView[]> {
  const rows = await db.$queryRaw<ChatRow[]>`${CHAT_SELECT} AND p."spaceId" = ${scope.spaceId}
    ORDER BY p.status, p."createdAt" DESC, p.id LIMIT 500`;
  return openChats(db, rows);
}

/** The chat of one practice, or a missing answer for whoever does not see it. */
export async function getKoalaPracticeChat(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaPracticeChatView> {
  const rows = await db.$queryRaw<ChatRow[]>`${CHAT_SELECT} AND p."spaceId" = ${scope.spaceId}
    AND p.id = ${practiceId}`;
  const [chat] = await openChats(db, rows);
  if (!chat) throw missing();
  return chat;
}

/**
 * Every company and practice a consultant is invited to. The consultant's active assignments are
 * read with one narrow system query; each company is then read in that company's space with the
 * consultant's own identity, so the database decides what they see there.
 */
export async function listKoalaConsultantPracticeChats(
  prisma: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  userId: string,
): Promise<Array<{ spaceId: string; name: string; chats: KoalaPracticeChatView[] }>> {
  const companies = await runAsSystem(
    "koala practice chat: the companies of this consultant",
    () => prisma.$queryRaw<Array<{ spaceId: string; name: string }>>`
      SELECT a."spaceId", s.name FROM koala_consultant_assignments a
        JOIN spaces s ON s.id = a."spaceId" AND s."deletingAt" IS NULL
        JOIN koala_consultant_accounts k ON k."userId" = a."consultantId"
      WHERE a."consultantId" = ${userId} AND a."removedAt" IS NULL
      ORDER BY a."createdAt", a.id`,
  );
  const result = [];
  for (const company of companies) {
    const chats = await runAsTenant({ spaceId: company.spaceId, userId }, () =>
      listKoalaPracticeChats(prisma, { spaceId: company.spaceId, userId }),
    );
    if (chats.length) result.push({ ...company, chats });
  }
  return result;
}

type MessageRow = Omit<KoalaPracticeMessageView, "mine" | "document" | "citations"> & {
  spaceId: string;
  citations: unknown;
  sourceId: string | null;
  versionId: string | null;
  fileName: string | null;
  version: number | null;
  documentLevel: string | null;
};

async function openMessage(db: Tx, row: MessageRow, userId: string) {
  const { spaceId, sourceId, versionId, fileName, version, citations, documentLevel, ...rest } =
    row;
  return {
    ...rest,
    text: await koalaText(db, "koala_practice_messages", row.id, spaceId).open("text", row.text),
    citations: Array.isArray(citations) ? citations.filter((c) => typeof c === "string") : [],
    document:
      sourceId && versionId && fileName && version
        ? { sourceId, versionId, fileName, version, level: koalaDataLevel(documentLevel) }
        : null,
    mine: row.kind === "person" && row.authorUserId === userId,
  } satisfies KoalaPracticeMessageView;
}

const MESSAGE_SELECT = Sql.sql`SELECT m.id, m."spaceId", m.kind, m.side, m."authorUserId",
    COALESCE(NULLIF(btrim(u.name), ''), 'Persona') AS "authorName", m."agentName", m.text,
    m."replyToId", m.citations, m."createdAt",
    v."sourceId", v.id AS "versionId", v."fileName", v.version, l.level AS "documentLevel"
  FROM koala_practice_messages m
    LEFT JOIN "user" u ON u.id = m."authorUserId"
    LEFT JOIN koala_source_versions v ON v.id = m."sourceVersionId"
    LEFT JOIN koala_artifact_levels l ON l."artifactId" = v."artifactId"`;

/** The latest messages of the chat, oldest first; `after` reads only what came since. */
export async function listKoalaPracticeMessages(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
  options: { after?: Date } = {},
): Promise<KoalaPracticeMessageView[]> {
  await getKoalaPracticeChat(db, scope, practiceId);
  const rows = await db.$queryRaw<MessageRow[]>`SELECT * FROM (${MESSAGE_SELECT}
      WHERE m."practiceId" = ${practiceId} AND m."spaceId" = ${scope.spaceId}
        ${options.after ? Sql.sql`AND m."createdAt" > ${options.after}` : Sql.empty}
      ORDER BY m."createdAt" DESC, m.id DESC LIMIT ${KOALA_PRACTICE_CHAT_LIMITS.page}) recent
    ORDER BY "createdAt", id`;
  return Promise.all(rows.map((row) => openMessage(db, row, scope.userId)));
}

export async function getKoalaPracticeMessage(
  db: Tx,
  scope: KoalaPracticeScope,
  messageId: string,
): Promise<KoalaPracticeMessageView | null> {
  const [row] = await db.$queryRaw<MessageRow[]>`${MESSAGE_SELECT}
    WHERE m.id = ${messageId} AND m."spaceId" = ${scope.spaceId}`;
  return row ? openMessage(db, row, scope.userId) : null;
}

/** A person writes in the chat, with or without a document of the practice. */
export function sendKoalaPracticeMessage(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; text: string; sourceVersionId?: string | null },
): Promise<KoalaPracticeMessageView> {
  const text = clean(input.text, KOALA_PRACTICE_CHAT_LIMITS.text, "Messaggio");
  return db.$transaction(async (tx) => {
    const chat = await getKoalaPracticeChat(tx, scope, input.practiceId);
    if (chat.status !== "open")
      throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
    const id = randomUUID();
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_messages
          (id, "spaceId", "practiceId", kind, "authorUserId", side, text, "sourceVersionId")
        VALUES (${id}, ${scope.spaceId}, ${input.practiceId}, 'person', ${scope.userId}, 'company',
          ${await koalaText(tx, "koala_practice_messages", id, scope.spaceId).seal("text", text)},
          ${input.sourceVersionId ?? null})`;
    } catch (error) {
      return refused(error);
    }
    const message = await getKoalaPracticeMessage(tx, scope, id);
    if (!message) throw missing();
    return message;
  });
}

type RequestRow = Omit<KoalaPracticeRequestView, "title"> & { spaceId: string; title: string };
const REQUEST_SELECT = Sql.sql`SELECT r.id, r."spaceId", r.title, r.side, r.status, r."createdAt", r."updatedAt",
    COALESCE(NULLIF(btrim(c.name), ''), 'Persona') AS "createdByName",
    CASE WHEN r."updatedAt" > r."createdAt" THEN COALESCE(NULLIF(btrim(w.name), ''), 'Persona') END AS "updatedByName"
  FROM koala_practice_requests r
    LEFT JOIN "user" c ON c.id = r."createdByUserId"
    LEFT JOIN "user" w ON w.id = r."updatedByUserId"`;
const openRequest = async (db: Tx, { spaceId, ...row }: RequestRow) => ({
  ...row,
  title: await koalaText(db, "koala_practice_requests", row.id, spaceId).open("title", row.title),
});

/** Requests of the chat: open and waiting first, then done, newest change first. */
export async function listKoalaPracticeRequests(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaPracticeRequestView[]> {
  await getKoalaPracticeChat(db, scope, practiceId);
  const rows = await db.$queryRaw<RequestRow[]>`${REQUEST_SELECT}
    WHERE r."practiceId" = ${practiceId} AND r."spaceId" = ${scope.spaceId}
    ORDER BY (r.status = 'done'), r."updatedAt" DESC, r.id LIMIT 500`;
  return Promise.all(rows.map((row) => openRequest(db, row)));
}

async function requireRequest(db: Tx, scope: KoalaPracticeScope, id: string) {
  const [row] = await db.$queryRaw<RequestRow[]>`${REQUEST_SELECT}
    WHERE r.id = ${id} AND r."spaceId" = ${scope.spaceId}`;
  if (!row) throw new KoalaPracticeError("NOT_FOUND", "Richiesta non trovata");
  return openRequest(db, row);
}

/** Either side asks the other for something: a request starts open. */
export function openKoalaPracticeRequest(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; title: string },
): Promise<KoalaPracticeRequestView> {
  const title = clean(input.title, KOALA_PRACTICE_CHAT_LIMITS.title, "Richiesta");
  return db.$transaction(async (tx) => {
    const chat = await getKoalaPracticeChat(tx, scope, input.practiceId);
    if (chat.status !== "open")
      throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
    const id = randomUUID();
    try {
      await tx.$executeRaw`INSERT INTO koala_practice_requests
          (id, "spaceId", "practiceId", title, side, "createdByUserId")
        VALUES (${id}, ${scope.spaceId}, ${input.practiceId},
          ${await koalaText(tx, "koala_practice_requests", id, scope.spaceId).seal("title", title)},
          'company', ${scope.userId})`;
    } catch (error) {
      return refused(error);
    }
    return requireRequest(tx, scope, id);
  });
}

/** Either side moves a request: open, waiting (in attesa), done (fatta). */
export function setKoalaPracticeRequestStatus(
  db: Db,
  scope: KoalaPracticeScope,
  input: { practiceId: string; requestId: string; status: KoalaRequestStatus },
): Promise<KoalaPracticeRequestView> {
  if (!KOALA_REQUEST_STATUSES.includes(input.status))
    throw new KoalaPracticeError("BAD_REQUEST", "Stato non valido");
  return db.$transaction(async (tx) => {
    await getKoalaPracticeChat(tx, scope, input.practiceId);
    let changed: number;
    try {
      changed = await tx.$executeRaw`UPDATE koala_practice_requests SET status = ${input.status}
        WHERE id = ${input.requestId} AND "practiceId" = ${input.practiceId}
          AND "spaceId" = ${scope.spaceId}`;
    } catch (error) {
      return refused(error);
    }
    if (!changed) throw new KoalaPracticeError("NOT_FOUND", "Richiesta non trovata");
    return requireRequest(tx, scope, input.requestId);
  });
}

/**
 * Livelli: the level of each readable version of the practice's documents, by version. A file
 * nobody labelled is Privato. Read under the caller's barriers, like the documents themselves.
 */
export async function koalaPracticeVersionLevels(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<Map<string, KoalaDataLevel>> {
  await getKoalaPracticeChat(db, scope, practiceId);
  const rows = await db.$queryRaw<Array<{ id: string; level: string | null }>>`
    SELECT v.id, l.level FROM koala_source_versions v
      LEFT JOIN koala_artifact_levels l ON l."artifactId" = v."artifactId"
    WHERE v."practiceId" = ${practiceId} AND v."spaceId" = ${scope.spaceId}`;
  return new Map(rows.map((row) => [row.id, koalaDataLevel(row.level)]));
}
