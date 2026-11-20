import type { PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";
import { listKoalaEpisodes } from "./koala-memory-episodes.js";
import type { KoalaChatSide } from "./koala-practice-chat.js";
import { getKoalaPracticeChat } from "./koala-practice-chat.js";
import type { KoalaPracticeScope } from "./koala-practices.js";

/**
 * Koala fork, chat di pratica, blocco A: what happened recently in a practice, as the chat shows
 * it. Read at the moment from the rows themselves, each through its own barrier: documents and
 * people of the practice, requests and agent answers of the chat, episodes of the practice's
 * memory (which keep the agent barrier: a consultant sees only those no agent produced).
 */
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

export type KoalaPracticeActivityKind =
  | "document"
  | "request.opened"
  | "request.open"
  | "request.waiting"
  | "request.done"
  | "person.joined"
  | "person.left"
  | "agent.answered"
  | "episode";
export type KoalaPracticeActivityView = {
  id: string;
  kind: KoalaPracticeActivityKind;
  at: Date;
  /** Who did it: a person's name, or the agent's. */
  who: string | null;
  /** What it concerns: a document, a request, a person or an episode. */
  label: string;
  side: KoalaChatSide | null;
};
export const KOALA_PRACTICE_ACTIVITY_LIMIT = 40;

type Row = {
  id: string;
  spaceId: string;
  at: Date;
  who: string | null;
  side: KoalaChatSide | null;
};

async function documents(db: Tx, practiceId: string) {
  const rows = await db.$queryRaw<Array<Row & { sourceId: string; title: string }>>`
    SELECT v.id, v."spaceId", v."receivedAt" AS at, NULLIF(btrim(v."broughtByName"), '') AS who,
      CASE v.origin WHEN 'external' THEN 'consultant' ELSE 'company' END AS side,
      s.id AS "sourceId", s.title
    FROM koala_source_versions v JOIN koala_sources s ON s.id = v."sourceId"
    WHERE v."practiceId" = ${practiceId} AND v."revokedAt" IS NULL AND s."revokedAt" IS NULL
    ORDER BY v."receivedAt" DESC LIMIT ${KOALA_PRACTICE_ACTIVITY_LIMIT}`;
  return Promise.all(
    rows.map(async (row) => ({
      id: `document:${row.id}`,
      kind: "document" as const,
      at: row.at,
      who: row.who,
      side: row.side,
      label: await koalaText(db, "koala_sources", row.sourceId, row.spaceId).open(
        "title",
        row.title,
      ),
    })),
  );
}

async function requests(db: Tx, practiceId: string) {
  const rows = await db.$queryRaw<
    Array<
      Row & {
        title: string;
        status: "open" | "waiting" | "done";
        updatedAt: Date;
        changedBy: string | null;
        changedSide: KoalaChatSide | null;
      }
    >
  >`SELECT r.id, r."spaceId", r."createdAt" AS at, r.title, r.status, r."updatedAt",
      NULLIF(btrim(c.name), '') AS who, r.side,
      NULLIF(btrim(w.name), '') AS "changedBy",
      CASE WHEN w.id IS NULL THEN NULL
        WHEN EXISTS (SELECT 1 FROM koala_practice_members pm WHERE pm."practiceId" = r."practiceId"
          AND pm."userId" = w.id AND pm.role = 'consultant') THEN 'consultant' ELSE 'company' END AS "changedSide"
    FROM koala_practice_requests r
      LEFT JOIN "user" c ON c.id = r."createdByUserId"
      LEFT JOIN "user" w ON w.id = r."updatedByUserId"
    WHERE r."practiceId" = ${practiceId}
    ORDER BY r."updatedAt" DESC LIMIT ${KOALA_PRACTICE_ACTIVITY_LIMIT}`;
  const out: KoalaPracticeActivityView[] = [];
  for (const row of rows) {
    const label = await koalaText(db, "koala_practice_requests", row.id, row.spaceId).open(
      "title",
      row.title,
    );
    out.push({
      id: `request:${row.id}`,
      kind: "request.opened",
      at: row.at,
      who: row.who,
      side: row.side,
      label,
    });
    if (row.updatedAt > row.at)
      out.push({
        id: `request:${row.id}:${row.updatedAt.toISOString()}`,
        kind: `request.${row.status}`,
        at: row.updatedAt,
        who: row.changedBy,
        side: row.changedSide,
        label,
      });
  }
  return out;
}

async function people(db: Tx, practiceId: string) {
  const rows = await db.$queryRaw<
    Array<{ id: string; name: string; role: string; createdAt: Date; removedAt: Date | null }>
  >`SELECT pm.id, COALESCE(NULLIF(btrim(u.name), ''), 'Persona') AS name, pm.role,
      pm."createdAt", pm."removedAt"
    FROM koala_practice_members pm JOIN "user" u ON u.id = pm."userId"
    WHERE pm."practiceId" = ${practiceId} AND pm.role IN ('member', 'consultant')
    ORDER BY GREATEST(pm."createdAt", COALESCE(pm."removedAt", pm."createdAt")) DESC
    LIMIT ${KOALA_PRACTICE_ACTIVITY_LIMIT}`;
  return rows.flatMap((row) => {
    const side: KoalaChatSide = row.role === "consultant" ? "consultant" : "company";
    const joined = {
      id: `person:${row.id}`,
      kind: "person.joined" as const,
      at: row.createdAt,
      who: null,
      side,
      label: row.name,
    };
    return row.removedAt
      ? [
          joined,
          {
            ...joined,
            id: `person:${row.id}:left`,
            kind: "person.left" as const,
            at: row.removedAt,
          },
        ]
      : [joined];
  });
}

async function answers(db: Tx, practiceId: string) {
  const rows = await db.$queryRaw<Array<Row & { asker: string | null }>>`
    SELECT m.id, m."spaceId", m."createdAt" AS at, m."agentName" AS who, m.side,
      NULLIF(btrim(u.name), '') AS asker
    FROM koala_practice_messages m LEFT JOIN "user" u ON u.id = m."authorUserId"
    WHERE m."practiceId" = ${practiceId} AND m.kind = 'agent'
    ORDER BY m."createdAt" DESC LIMIT ${KOALA_PRACTICE_ACTIVITY_LIMIT}`;
  return rows.map((row) => ({
    id: `answer:${row.id}`,
    kind: "agent.answered" as const,
    at: row.at,
    who: row.who,
    side: row.side,
    label: row.asker ?? "Persona",
  }));
}

/** The latest activity of the practice, newest first, for whoever sees its chat. */
export async function listKoalaPracticeActivity(
  db: Tx,
  scope: KoalaPracticeScope,
  practiceId: string,
): Promise<KoalaPracticeActivityView[]> {
  await getKoalaPracticeChat(db, scope, practiceId);
  const episodes = (await listKoalaEpisodes(db, scope, practiceId))
    .slice(-KOALA_PRACTICE_ACTIVITY_LIMIT)
    .map((episode) => ({
      id: `episode:${episode.id}`,
      kind: "episode" as const,
      at: episode.occurredAt,
      who: null,
      side: null,
      label: episode.title,
    }));
  const all = [
    ...(await documents(db, practiceId)),
    ...(await requests(db, practiceId)),
    ...(await people(db, practiceId)),
    ...(await answers(db, practiceId)),
    ...episodes,
  ];
  return all
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
    .slice(0, KOALA_PRACTICE_ACTIVITY_LIMIT);
}
