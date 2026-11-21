import type { PrismaClient } from "./database/client.js";
import type { KoalaPracticeScope } from "./koala-practices.js";

/**
 * Koala fork, memoria fase 5: what the collaboration screens read. Every query runs as the person
 * asking, so the database's barriers decide what each of them sees.
 */
type Db = Pick<PrismaClient, "$queryRaw">;

export type KoalaAgentView = {
  id: string;
  name: string;
  color: string;
  koalaAppearance: unknown;
};

export type KoalaPendingRequestView = {
  id: string;
  runId: string;
  threadId: string;
  kind: string;
  /** The short code to answer from email or WhatsApp. */
  code: string | null;
  title: string;
  agent: KoalaAgentView | null;
  createdAt: Date;
  expiresAt: Date | null;
};

const agentOf = (row: {
  botId: string | null;
  botName: string | null;
  botColor: string | null;
  botAppearance: unknown;
}): KoalaAgentView | null =>
  row.botId
    ? {
        id: row.botId,
        name: row.botName ?? "",
        color: row.botColor ?? "",
        koalaAppearance: row.botAppearance ?? null,
      }
    : null;

/** The requests waiting for this person's answer, newest first, with the card's own title. */
export async function listKoalaPendingRequests(
  db: Db & Pick<PrismaClient, "message">,
  scope: KoalaPracticeScope,
): Promise<KoalaPendingRequestView[]> {
  const rows = await db.$queryRaw<
    Array<{
      id: string;
      runId: string;
      threadId: string;
      kind: string;
      code: string | null;
      messageId: string;
      effectId: string;
      botId: string | null;
      botName: string | null;
      botColor: string | null;
      botAppearance: unknown;
      createdAt: Date;
      expiresAt: Date | null;
    }>
  >`SELECT p.id, p."runId", p."threadId", p.kind, p."shortCode" AS code, p."messageId", p."effectId", b.id AS "botId",
      b.name AS "botName", b.color AS "botColor", b."koalaAppearance" AS "botAppearance",
      p."createdAt", p."expiresAt"
    FROM koala_pending_approvals p
    LEFT JOIN runs r ON r.id = p."runId"
    LEFT JOIN bots b ON b.id = r."botId"
    WHERE p."spaceId" = ${scope.spaceId} AND p."askedUserId" = ${scope.userId} AND p.status = 'waiting'
      AND (p."expiresAt" IS NULL OR p."expiresAt" > CURRENT_TIMESTAMP)
      -- Koala fork, revisione coordinatore (21/11/2026): a request is listed only while its turn
      -- still waits for it; one whose turn ended or was cancelled is not needed any more.
      AND r.status = 'waiting_input'
      AND EXISTS (SELECT 1 FROM external_effects e WHERE e.id = p."effectId" AND e.status = 'intended')
    ORDER BY p."createdAt" DESC, p.id LIMIT 200`;
  // Read through the client, which opens sealed message content.
  const messages = rows.length
    ? await db.message.findMany({
        where: { id: { in: rows.map((row) => row.messageId) } },
        select: { id: true, blocks: true },
      })
    : [];
  return rows.map((row) => {
    const stored = messages.find((message) => message.id === row.messageId)?.blocks;
    const blocks = Array.isArray(stored) ? (stored as Array<Record<string, unknown>>) : [];
    const card = blocks.find(
      (block) => block.kind === "ask" && block.approvalEffectId === row.effectId,
    );
    return {
      id: row.id,
      runId: row.runId,
      threadId: row.threadId,
      kind: row.kind,
      code: row.code,
      title: typeof card?.text === "string" ? card.text : row.kind,
      agent: agentOf(row),
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
  });
}

/** Names of people of the space, for «who changed what». */
export async function koalaPeopleNames(db: Db, scope: KoalaPracticeScope, ids: readonly string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db.$queryRaw<Array<{ id: string; name: string | null }>>`
    SELECT u.id, u.name FROM "user" u
    WHERE u.id = ANY(${[...new Set(ids)]}::text[]) AND u.id IN (
      SELECT m."userId" FROM space_members m WHERE m."spaceId" = ${scope.spaceId})`;
  return new Map(rows.map((row) => [row.id, row.name ?? ""]));
}

export async function koalaIsSpaceManager(db: Db, scope: KoalaPracticeScope): Promise<boolean> {
  const [row] = await db.$queryRaw<Array<{ manager: boolean }>>`
    SELECT koala_space_manager_user(${scope.spaceId}, ${scope.userId}) AS manager`;
  return row?.manager ?? false;
}

export type KoalaOutcomeListView = {
  id: string;
  practiceId: string;
  kind: "client_document" | "practice_email";
  documentName: string | null;
  status: "proposed" | "approved" | "rejected" | "delivered";
  agent: KoalaAgentView | null;
  createdAt: Date;
  decidedAt: Date | null;
  deliveredAt: Date | null;
};

/** The important outcomes of the practices this person sees: to approve first, then the rest. */
export async function listKoalaOutcomes(
  db: Db,
  scope: KoalaPracticeScope,
): Promise<KoalaOutcomeListView[]> {
  const rows = await db.$queryRaw<
    Array<
      Omit<KoalaOutcomeListView, "agent"> & {
        botId: string | null;
        botName: string | null;
        botColor: string | null;
        botAppearance: unknown;
      }
    >
  >`SELECT o.id, o."practiceId", o.kind, a.name AS "documentName", o.status, b.id AS "botId",
      b.name AS "botName", b.color AS "botColor", b."koalaAppearance" AS "botAppearance",
      o."createdAt", o."decidedAt", o."deliveredAt"
    FROM koala_outcomes o
    LEFT JOIN artifacts a ON a.id = o."artifactId"
    LEFT JOIN bots b ON b.id = o."botId"
    WHERE o."spaceId" = ${scope.spaceId}
    ORDER BY (o.status = 'proposed') DESC, o."createdAt" DESC, o.id LIMIT 200`;
  return rows.map(({ botId, botName, botColor, botAppearance, ...row }) => ({
    ...row,
    agent: agentOf({ botId, botName, botColor, botAppearance }),
  }));
}
