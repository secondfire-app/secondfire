import { createHash } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import { storedMessageBlocks } from "@rakazo/db";
import { chatContent } from "../chat/content.js";
import type { DataLevel, PilotActor } from "../data-levels.js";

type SourceKind = "chat" | "practice" | "sheet" | "note";
type MemorySource = {
  id: string;
  kind: SourceKind;
  title: string;
  body: string;
  level?: DataLevel;
  canWrite?: boolean;
};
type SealedSource = MemorySource & { table: string; owner: string };
export type AgentMemoryScope = {
  chatId?: string;
  sharedSheets: boolean;
  includeRestricted: boolean;
};

const stopWords = new Set(
  "alla alle che chi come cosa dal dei del della dove gli hai il la le lo nel nei per puoi qual quale quanto sono tra una".split(
    " ",
  ),
);
const words = (value: string) =>
  (
    value
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => word.length > 1 && !stopWords.has(word));

// The pilot vocabulary stands in for a fingerprint provider in offline verification.
const fixtureTerms = new Map([
  ["scadenza", "termine"],
  ["scadenze", "termine"],
  ["termini", "termine"],
  ["costo", "prezzo"],
  ["costi", "prezzo"],
  ["prezzi", "prezzo"],
]);

function fakeFingerprint(terms: string[]) {
  return new Set(terms.map((term) => fixtureTerms.get(term) ?? term));
}

export function duplicateFingerprint(body: string) {
  return createHash("sha256")
    .update(body.normalize("NFC").trim().replace(/\s+/gu, " "))
    .digest("hex");
}

async function sealedSources(prisma: PrismaClient, scope?: AgentMemoryScope, id?: string) {
  const all = scope === undefined;
  const chatId = scope?.chatId ?? null;
  const sheets = all || scope.sharedSheets;
  const restricted = all || scope.includeRestricted;
  const sourceId = id ?? null;
  return prisma.$queryRaw<SealedSource[]>`
    (SELECT 'koala_pilot_chat_messages' AS "table", m.chat_id AS owner, m.id, c.name AS title, m.body,
      CASE WHEN c.practice THEN 'practice' ELSE 'chat' END AS kind,
      m.level::text,
      NOT c.practice AND COALESCE(m.author_id = koala_pilot_actor_user(), false) AND NOT EXISTS (
        SELECT 1 FROM koala_pilot_memory_receipts receipt WHERE receipt.message_id = m.id
      ) AS "canWrite"
     FROM koala_pilot_chat_messages m JOIN koala_pilot_chats c ON c.id = m.chat_id
     WHERE (${all} OR c.id = ${chatId}::uuid)
       AND (${restricted} OR m.level <> 'riservato')
       AND (${sourceId}::uuid IS NULL OR m.id = ${sourceId}::uuid)
     ORDER BY m.created_at DESC, m.id LIMIT 200)
    UNION ALL
    (SELECT 'koala_pilot_source_versions', s.id, v.id, s.name, v.body,
      CASE WHEN p.id IS NOT NULL OR c.practice THEN 'practice' ELSE 'note' END, v.level::text, false
     FROM koala_pilot_sources s
     LEFT JOIN koala_pilot_projects p ON p.id = s.project_id
     LEFT JOIN koala_pilot_chats c ON c.id = s.chat_id
     JOIN LATERAL (
       SELECT id, body, level FROM koala_pilot_source_versions
       WHERE source_id = s.id ORDER BY version DESC LIMIT 1
     ) v ON true
     WHERE (${all} OR s.chat_id = ${chatId}::uuid)
       AND (${restricted} OR v.level <> 'riservato')
       AND (${sourceId}::uuid IS NULL OR v.id = ${sourceId}::uuid)
     ORDER BY s.id LIMIT 200)
    UNION ALL
    (SELECT 'koala_pilot_memory_revisions', id, revision_id, title, body, 'sheet', 'privato', false
     FROM koala_pilot_memory_current WHERE ${sheets} AND state = 'active' AND kind = 'sheet'
       AND (${sourceId}::uuid IS NULL OR revision_id = ${sourceId}::uuid)
     ORDER BY created_at DESC, id LIMIT 200)
  `;
}

async function openSealedSources(
  prisma: PrismaClient,
  actor: PilotActor,
  scope?: AgentMemoryScope,
  id?: string,
) {
  const cipher = chatContent(prisma, actor);
  return Promise.all(
    (await sealedSources(prisma, scope, id)).map(async ({ table, owner, body, ...source }) => ({
      ...source,
      body: await cipher.open(table, source.id, owner, body),
      sourceVersion: table === "koala_pilot_source_versions",
    })),
  );
}

export async function openMemorySource(
  prisma: PrismaClient,
  actor: PilotActor,
  scope: AgentMemoryScope,
  id: string,
) {
  return (await openSealedSources(prisma, actor, scope, id))[0];
}

async function personalSources(prisma: PrismaClient, actor: PilotActor): Promise<MemorySource[]> {
  const { spaceId, userId } = actor;
  const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT koala_pilot_insider(${spaceId}) AS allowed
  `;
  if (!row?.allowed) return [];
  const [chats, notes, documents] = await Promise.all([
    prisma.message.findMany({
      where: {
        externalTranscriptFor: null,
        thread: { spaceId, userId, groupId: null, externalConversationId: null },
      },
      select: { id: true, blocks: true, thread: { select: { bot: { select: { name: true } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    prisma.scratchpadItem.findMany({
      where: { spaceId, userId },
      select: { id: true, title: true, notes: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    prisma.memoryDocument.findMany({
      where: { spaceId, userId },
      select: { id: true, path: true, content: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
  ]);
  return [
    ...chats.map(
      (m): MemorySource => ({
        id: m.id,
        kind: "chat",
        title: m.thread.bot?.name ?? "Chat",
        body: storedMessageBlocks(m)
          .map((block) => (block.kind === "text" ? block.text : ""))
          .join("\n"),
      }),
    ),
    ...notes.map((n): MemorySource => ({ id: n.id, kind: "note", title: n.title, body: n.notes })),
    ...documents.map(
      (d): MemorySource => ({ id: d.id, kind: "sheet", title: d.path, body: d.content }),
    ),
  ];
}

export async function searchMemory(
  prisma: PrismaClient,
  actor: PilotActor,
  query: string,
  scope?: AgentMemoryScope,
) {
  const queryTerms = words(query);
  if (!queryTerms.length) return [];
  const [opened, personal] = await Promise.all([
    openSealedSources(prisma, actor, scope),
    scope ? [] : personalSources(prisma, actor),
  ]);
  const fingerprint =
    process.env.KOALA_PILOT_FAKE_FINGERPRINTS === "1"
      ? fakeFingerprint
      : (terms: string[]) => new Set(terms);
  const wanted = [...fingerprint(queryTerms)];
  return [...opened, ...personal]
    .map((source) => {
      const terms = fingerprint(words(`${source.title}\n${source.body}`));
      const score = wanted.filter((term) => terms.has(term)).length / wanted.length;
      return { source, score };
    })
    .filter(({ score }) => score === 1)
    .slice(0, 5)
    .map(({ source }) => ({ ...source, body: source.body.slice(0, 8000) }));
}
