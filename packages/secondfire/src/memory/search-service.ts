import { createHash } from "node:crypto";
import type { AdapterContext } from "@secondfire/adapter-kit";
import { readSecondfireEnv } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { restrictedMemoryThreadIds, storedMessageBlocks } from "@secondfire/db";
import { chatContent } from "../chat/content.js";
import type { DataLevel, PilotActor } from "../data-levels.js";
import type { OrganizationMemoryResolver } from "./arkbrain-secondfire-memory.js";
import { organizationDocumentLevel } from "./arkbrain-secondfire-memory.js";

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
  organizationMemory?: { context: AdapterContext; resolve: OrganizationMemoryResolver };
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

async function sealedSources(
  prisma: PrismaClient,
  scope?: AgentMemoryScope,
  id?: string,
  omitSheets = false,
) {
  const all = scope === undefined;
  const chatId = scope?.chatId ?? null;
  const sheets = !omitSheets && (all || (scope.sharedSheets && !scope.organizationMemory));
  const restricted = all || scope.includeRestricted;
  const sourceId = id ?? null;
  return prisma.$queryRaw<SealedSource[]>`
    (SELECT 'koala_pilot_chat_messages' AS "table", m.chat_id AS owner, m.id, c.name AS title, m.body,
      CASE WHEN c.practice THEN 'practice' ELSE 'chat' END AS kind,
      m.level::text,
      NOT c.practice AND COALESCE(m.author_id = secondfire_pilot_actor_user(), false) AND NOT EXISTS (
        SELECT 1 FROM secondfire_pilot_memory_receipts receipt WHERE receipt.message_id = m.id
      ) AS "canWrite"
     FROM secondfire_pilot_chat_messages m JOIN secondfire_pilot_chats c ON c.id = m.chat_id
     WHERE (${all} OR c.id = ${chatId}::uuid)
       AND (${restricted} OR m.level <> 'riservato')
       AND (${sourceId}::uuid IS NULL OR m.id = ${sourceId}::uuid)
     ORDER BY m.created_at DESC, m.id LIMIT 200)
    UNION ALL
    (SELECT 'koala_pilot_source_versions', s.id, v.id, s.name, v.body,
      CASE WHEN p.id IS NOT NULL OR c.practice THEN 'practice' ELSE 'note' END, v.level::text, false
     FROM secondfire_pilot_sources s
     LEFT JOIN secondfire_pilot_projects p ON p.id = s.project_id
     LEFT JOIN secondfire_pilot_chats c ON c.id = s.chat_id
     JOIN LATERAL (
       SELECT id, body, level FROM secondfire_pilot_source_versions
       WHERE source_id = s.id ORDER BY version DESC LIMIT 1
     ) v ON true
     WHERE (${all} OR s.chat_id = ${chatId}::uuid)
       AND (${restricted} OR v.level <> 'riservato')
       AND (${sourceId}::uuid IS NULL OR v.id = ${sourceId}::uuid)
     ORDER BY s.id LIMIT 200)
    UNION ALL
    (SELECT 'koala_pilot_memory_revisions', id, revision_id, title, body, 'sheet', 'privato', false
     FROM secondfire_pilot_memory_current WHERE ${sheets} AND state = 'active' AND kind = 'sheet'
       AND (${sourceId}::uuid IS NULL OR revision_id = ${sourceId}::uuid)
     ORDER BY created_at DESC, id LIMIT 200)
  `;
}

async function openSealedSources(
  prisma: PrismaClient,
  actor: PilotActor,
  scope?: AgentMemoryScope,
  id?: string,
  omitSheets = false,
) {
  const cipher = chatContent(prisma, actor);
  return Promise.all(
    (await sealedSources(prisma, scope, id, omitSheets)).map(
      async ({ table, owner, body, ...source }) => ({
        ...source,
        body: await cipher.open(table, source.id, owner, body),
        sourceVersion: table === "koala_pilot_source_versions",
      }),
    ),
  );
}

export async function openMemorySource(
  prisma: PrismaClient,
  actor: PilotActor,
  scope: AgentMemoryScope,
  id: string,
) {
  if (scope.organizationMemory && scope.sharedSheets) {
    const { resolve, context } = scope.organizationMemory;
    const remote = await resolve(context, async (store): Promise<MemorySource | undefined> => {
      const row = await store.get(id);
      if (
        !row ||
        row.scope_id !== store.groupScope ||
        row.metadata.spaceId !== actor.spaceId ||
        row.state !== "active" ||
        !row.labels.includes("secondfire-sheet")
      )
        return;
      return {
        id,
        kind: "sheet",
        title: row.title,
        body: row.body,
        level: organizationDocumentLevel(row.sensitivity),
      };
    });
    if (remote?.value) return remote.value;
  }
  return (await openSealedSources(prisma, actor, scope, id))[0];
}

async function personalSources(
  prisma: PrismaClient,
  actor: PilotActor,
  omitDocuments: boolean,
): Promise<MemorySource[]> {
  const { spaceId, userId } = actor;
  const [row] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT secondfire_pilot_insider(${spaceId}) AS allowed
  `;
  if (!row?.allowed) return [];
  const [chats, notes, documents] = await Promise.all([
    prisma.message.findMany({
      where: {
        externalTranscriptFor: null,
        thread: { spaceId, userId, groupId: null, externalConversationId: null },
      },
      select: {
        id: true,
        threadId: true,
        blocks: true,
        thread: { select: { bot: { select: { name: true } } } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    prisma.scratchpadItem.findMany({
      where: { spaceId, userId },
      select: { id: true, title: true, notes: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    omitDocuments
      ? []
      : prisma.memoryDocument.findMany({
          where: { spaceId, userId },
          select: { id: true, path: true, content: true },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: 200,
        }),
  ]);
  const restricted = await restrictedMemoryThreadIds(
    prisma,
    chats.map(({ threadId }) => threadId),
  );
  return [
    ...chats
      .filter(({ threadId }) => !restricted.has(threadId))
      .map(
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
  humanMemory?: NonNullable<AgentMemoryScope["organizationMemory"]>,
) {
  const queryTerms = words(query);
  if (!queryTerms.length) return [];
  const remoteAccess = scope?.sharedSheets ? scope.organizationMemory : humanMemory;
  const remote = remoteAccess
    ? await remoteAccess.resolve(remoteAccess.context, async (store) => {
        const sheets = (await store.search(query, "secondfire-sheet")).map((hit) => ({
          ...hit,
          kind: "sheet" as const,
        }));
        if (scope) return sheets;
        const notes = (await store.search(query, "secondfire-note")).map((hit) => ({
          ...hit,
          kind: "note" as const,
        }));
        return [...sheets, ...notes];
      })
    : undefined;
  const [opened, personal] = await Promise.all([
    openSealedSources(prisma, actor, scope, undefined, remote !== undefined),
    scope ? [] : personalSources(prisma, actor, remote !== undefined),
  ]);
  const fingerprint =
    readSecondfireEnv("PILOT_FAKE_FINGERPRINTS") === "1"
      ? fakeFingerprint
      : (terms: string[]) => new Set(terms);
  const wanted = [...fingerprint(queryTerms)];
  const local = [...opened, ...personal]
    .map((source) => {
      const terms = fingerprint(words(`${source.title}\n${source.body}`));
      const score = wanted.filter((term) => terms.has(term)).length / wanted.length;
      return { source, score };
    })
    .filter(({ score }) => score === 1)
    .slice(0, 5)
    .map(({ source }) => ({ ...source, body: source.body.slice(0, 8000) }));
  const remoteSources = new Map<string, MemorySource>();
  for (const row of remote?.value ?? []) {
    if (!remoteSources.has(row.id))
      remoteSources.set(row.id, {
        id: row.id,
        kind: row.kind,
        title: row.title,
        body: row.text,
        level: organizationDocumentLevel(row.sensitivity),
      });
  }
  return [...local, ...remoteSources.values()].slice(0, 5);
}
