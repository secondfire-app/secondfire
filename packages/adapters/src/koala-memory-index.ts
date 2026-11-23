import type { KoalaMemoryDeposit } from "@rakazo/core";
import { koalaEncodeFingerprint, koalaMemoryNoteLines, koalaMemoryPieces } from "@rakazo/core";
import type { KoalaMemoryPieceInput, PrismaClient } from "@rakazo/db";
import {
  koalaDeleteMemoryPlaces,
  koalaMemoryChatCursor,
  koalaMemoryIndexCounts,
  koalaMemoryIndexedPlaces,
  koalaPendingMemoryPieces,
  koalaPracticeMemoryItems,
  koalaSetMemoryChatCursor,
  koalaStoreMemoryFingerprints,
  koalaWriteMemoryPlaces,
  runAsSystem,
  storedMessageBlocks,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaMemoryFingerprints } from "./koala-fingerprint-service.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). The background work that keeps the index of
 * the memory: it reads what was born or changed in each deposit, cuts it into pieces, writes
 * them (koala_memory_pieces) and asks the fingerprint service to read the ones it has not read.
 *
 * - Chats: messages of people and agents, in order of time, each read once (a cursor per space).
 * - Agents' notes: every memory document, one place per line, read again when its revision changes.
 * - Sheets: the files of the «Memoria» page, read again when the file changes, forgotten when it goes.
 * - Practices: the facts, passages and episodes that are valid now; a superseded or revoked row
 *   leaves the index.
 *
 * It runs as the system and can be repeated at any time: a place is replaced, never doubled.
 * If the fingerprint service is off the pieces are written anyway (search by words works) and
 * the fingerprints are computed at a later pass.
 */
export type KoalaMemorySheetSource = {
  path: string;
  title: string;
  description: string;
  body: string;
  /** What changes when the file changes (its last write). */
  version: string;
  updatedAt: Date;
};

export type KoalaMemoryIndexDeps = {
  prisma: PrismaClient;
  /** Absent or null: no fingerprint service; pieces wait for one. */
  fingerprints?: KoalaMemoryFingerprints | null;
  /** The sheets of the «Memoria» page and the one space they belong to. */
  sheets?: { spaceId: string; list(): Promise<KoalaMemorySheetSource[]> } | null;
};

export type KoalaMemoryIndexOptions = {
  /** False: only count what a pass would do. Nothing is written, no model is called. */
  apply?: boolean;
  /** Chat messages read in one pass, at most. */
  messages?: number;
  /** Pieces sent to the fingerprint service in one pass, at most. */
  fingerprints?: number;
  /** Messages newer than this are left for the next pass: their writer may still be at work. */
  settleMs?: number;
  now?: Date;
};

export type KoalaMemoryIndexReport = {
  spaceId: string;
  applied: boolean;
  /** Per deposit: places written (or to write), places removed (or to remove). */
  deposits: Record<KoalaMemoryDeposit, { written: number; removed: number }>;
  /** Fingerprints computed in this pass, and pieces still waiting for one. */
  fingerprints: {
    computed: number;
    waiting: number;
    service: "acceso" | "spento" | "non risponde";
  };
  /** Whether more chat messages are waiting than this pass read. */
  more: boolean;
};

const MESSAGES_PER_PASS = 2_000;
const FINGERPRINTS_PER_PASS = 512;
const PAGE = 500;

const sheetFolder = (path: string) =>
  path
    .replace(/^(\.\/|\/)+/, "")
    .split("/")
    .filter(Boolean)[0]
    ?.normalize("NFC")
    .toLowerCase() ?? "";

/** The text a person reads in a message: its text blocks. Deliveries are prompts, never results. */
export function koalaMemoryMessageText(message: { blocks: unknown }): string | null {
  const blocks = storedMessageBlocks(message as Parameters<typeof storedMessageBlocks>[0]);
  if (blocks.some((block) => block.kind === "delivery")) return null;
  const text = blocks
    .flatMap((block) =>
      block.kind === "text" && typeof block.text === "string" ? [block.text] : [],
    )
    .join("\n")
    .trim();
  return text || null;
}

async function chatPlaces(
  deps: KoalaMemoryIndexDeps,
  spaceId: string,
  options: Required<Pick<KoalaMemoryIndexOptions, "apply" | "messages" | "settleMs" | "now">>,
) {
  let cursor = await koalaMemoryChatCursor(deps.prisma, spaceId);
  const before = new Date(options.now.getTime() - options.settleMs);
  let written = 0;
  let read = 0;
  let more = false;
  for (;;) {
    const after = cursor;
    const messages = await runAsSystem("koala memory index: read new chat messages", () =>
      deps.prisma.message.findMany({
        where: {
          thread: { spaceId, helperBotId: null },
          role: { in: ["user", "bot"] },
          createdAt: { lt: before },
          ...(after
            ? {
                OR: [
                  { createdAt: { gt: after.at } },
                  { createdAt: after.at, id: { gt: after.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: PAGE,
        select: { id: true, threadId: true, seq: true, blocks: true, createdAt: true },
      }),
    );
    if (!messages.length) break;
    const places: KoalaMemoryPieceInput[] = messages.flatMap((message) => {
      const text = koalaMemoryMessageText(message);
      if (!text) return [];
      return [
        {
          deposit: "chat" as const,
          sourceKey: `message:${message.id}`,
          threadId: message.threadId,
          messageId: message.id,
          seq: message.seq,
          createdAt: message.createdAt,
          texts: koalaMemoryPieces(text),
        },
      ];
    });
    written += places.length;
    read += messages.length;
    const last = messages.at(-1)!;
    cursor = { at: last.createdAt, id: last.id };
    if (options.apply) {
      await koalaWriteMemoryPlaces(deps.prisma, spaceId, places);
      await koalaSetMemoryChatCursor(deps.prisma, spaceId, cursor);
    }
    if (messages.length < PAGE) break;
    if (read >= options.messages) {
      more = true;
      break;
    }
  }
  return { written, removed: 0, more };
}

/** Compares what a deposit holds now with what is indexed: what to write again, what to forget. */
async function reconcile(
  deps: KoalaMemoryIndexDeps,
  spaceId: string,
  deposit: KoalaMemoryDeposit,
  current: readonly KoalaMemoryPieceInput[],
  apply: boolean,
) {
  const indexed = new Map(
    (await koalaMemoryIndexedPlaces(deps.prisma, spaceId, deposit)).map((row) => [
      row.sourceKey,
      row.sourceVersion,
    ]),
  );
  const wanted = new Map(current.map((place) => [place.sourceKey, place]));
  const changed = current.filter(
    (place) => indexed.get(place.sourceKey) !== (place.sourceVersion ?? ""),
  );
  const gone = [...indexed.keys()].filter((key) => !wanted.has(key));
  if (apply) {
    await koalaDeleteMemoryPlaces(deps.prisma, spaceId, gone);
    for (let start = 0; start < changed.length; start += 100)
      await koalaWriteMemoryPlaces(deps.prisma, spaceId, changed.slice(start, start + 100), {
        replace: true,
      });
  }
  return { written: changed.length, removed: gone.length };
}

async function notePlaces(deps: KoalaMemoryIndexDeps, spaceId: string) {
  const documents = await runAsSystem("koala memory index: read the agents' notes", () =>
    deps.prisma.memoryDocument.findMany({
      where: { spaceId },
      select: { id: true, botId: true, path: true, content: true, revision: true, updatedAt: true },
    }),
  );
  return documents.flatMap((document) =>
    koalaMemoryNoteLines(document.content).map(
      ({ line, text }): KoalaMemoryPieceInput => ({
        deposit: "appunti",
        sourceKey: `note:${document.id}:${line}`,
        // A changed document shifts its lines: every line is read again at each revision.
        sourceVersion: String(document.revision),
        documentId: document.id,
        botId: document.botId,
        line,
        createdAt: document.updatedAt,
        title: document.path,
        texts: koalaMemoryPieces(text),
      }),
    ),
  );
}

async function sheetPlaces(deps: KoalaMemoryIndexDeps, spaceId: string) {
  if (!deps.sheets || deps.sheets.spaceId !== spaceId) return null;
  return (await deps.sheets.list()).map(
    (sheet): KoalaMemoryPieceInput => ({
      deposit: "foglio",
      sourceKey: `sheet:${sheet.path}`,
      sourceVersion: sheet.version,
      path: sheet.path,
      folder: sheetFolder(sheet.path),
      createdAt: sheet.updatedAt,
      title: sheet.title,
      texts: koalaMemoryPieces(`${sheet.title}\n${sheet.description}\n${sheet.body}`),
    }),
  );
}

async function practicePlaces(deps: KoalaMemoryIndexDeps, spaceId: string, userId: string) {
  return runAsSystem("koala memory index: read the valid memory of the practices", async () => {
    const practices = await deps.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM koala_practices WHERE "spaceId" = ${spaceId} AND "deletedAt" IS NULL`;
    const places: KoalaMemoryPieceInput[] = [];
    for (const practice of practices) {
      const items = await koalaPracticeMemoryItems(
        deps.prisma,
        { spaceId, userId },
        { practiceId: practice.id },
      );
      for (const item of items) {
        const base = { deposit: "pratica" as const, practiceId: practice.id };
        if (item.kind === "fact")
          places.push({
            ...base,
            sourceKey: `fact:${item.id}`,
            factId: item.id,
            createdAt: item.fact.activatedAt ?? item.fact.learnedAt,
            texts: koalaMemoryPieces(item.text),
          });
        else if (item.kind === "passage")
          places.push({
            ...base,
            sourceKey: `passage:${item.id}`,
            passageId: item.id,
            createdAt: item.passage.receivedAt,
            title: `${item.passage.sourceTitle}, ${item.passage.locator}`,
            texts: koalaMemoryPieces(item.text),
          });
        else
          places.push({
            ...base,
            sourceKey: `episode:${item.id}`,
            episodeId: item.id,
            createdAt: item.episode.occurredAt,
            texts: koalaMemoryPieces(item.text),
          });
      }
    }
    return places;
  });
}

/** Whose name a background fingerprint call carries in the Gateway's register: the space's owner. */
async function indexActor(prisma: PrismaClient, spaceId: string) {
  const [member] = await runAsSystem(
    "koala memory index: the space's owner",
    () =>
      prisma.$queryRaw<Array<{ userId: string }>>`
      SELECT "userId" FROM space_members WHERE "spaceId" = ${spaceId}
      ORDER BY (role = 'owner') DESC, "createdAt", id LIMIT 1`,
  );
  return member ? { spaceId, userId: member.userId } : null;
}

async function fingerprintPass(
  deps: KoalaMemoryIndexDeps,
  actor: { spaceId: string; userId: string },
  limit: number,
) {
  const service = deps.fingerprints;
  if (!service) return { computed: 0, service: "spento" as const };
  let computed = 0;
  while (computed < limit) {
    const pending = await koalaPendingMemoryPieces(
      deps.prisma,
      actor.spaceId,
      service.name,
      Math.min(64, limit - computed),
    );
    if (!pending.length) break;
    let vectors: number[][];
    try {
      vectors = await service.ofPassages(
        actor,
        pending.map((piece) => piece.text),
      );
    } catch (error) {
      getLogger().warn("koala memory index: the fingerprint service did not answer", { error });
      return { computed, service: "non risponde" as const };
    }
    await koalaStoreMemoryFingerprints(
      deps.prisma,
      actor.spaceId,
      service.name,
      pending.map((piece, index) => ({
        id: piece.id,
        fingerprint: koalaEncodeFingerprint(vectors[index]!),
      })),
    );
    computed += pending.length;
  }
  return { computed, service: "acceso" as const };
}

/** One pass over one space. With `apply: false` it only counts. */
export async function koalaIndexSpaceMemory(
  deps: KoalaMemoryIndexDeps,
  spaceId: string,
  options: KoalaMemoryIndexOptions = {},
): Promise<KoalaMemoryIndexReport> {
  const apply = options.apply ?? true;
  const actor = await indexActor(deps.prisma, spaceId);
  const empty = { written: 0, removed: 0 };
  const report: KoalaMemoryIndexReport = {
    spaceId,
    applied: apply,
    deposits: { chat: empty, foglio: empty, appunti: empty, pratica: empty },
    fingerprints: { computed: 0, waiting: 0, service: deps.fingerprints ? "acceso" : "spento" },
    more: false,
  };
  if (!actor) return report;
  const chat = await chatPlaces(deps, spaceId, {
    apply,
    messages: options.messages ?? MESSAGES_PER_PASS,
    settleMs: options.settleMs ?? 20_000,
    now: options.now ?? new Date(),
  });
  report.deposits.chat = { written: chat.written, removed: chat.removed };
  report.more = chat.more;
  report.deposits.appunti = await reconcile(
    deps,
    spaceId,
    "appunti",
    await notePlaces(deps, spaceId),
    apply,
  );
  const sheets = await sheetPlaces(deps, spaceId);
  // Without the sheets' folder at hand nothing is known about them: their pieces stay as they are.
  if (sheets) report.deposits.foglio = await reconcile(deps, spaceId, "foglio", sheets, apply);
  report.deposits.pratica = await reconcile(
    deps,
    spaceId,
    "pratica",
    await practicePlaces(deps, spaceId, actor.userId),
    apply,
  );
  if (apply) {
    const pass = await fingerprintPass(deps, actor, options.fingerprints ?? FINGERPRINTS_PER_PASS);
    report.fingerprints.computed = pass.computed;
    report.fingerprints.service = pass.service;
  }
  const counts = await koalaMemoryIndexCounts(deps.prisma, spaceId);
  report.fingerprints.waiting = counts.reduce((sum, row) => sum + row.pieces - row.fingerprints, 0);
  return report;
}

/** Every space, one after the other. A space that fails is logged and does not stop the others. */
export async function koalaIndexMemory(
  deps: KoalaMemoryIndexDeps,
  options: KoalaMemoryIndexOptions = {},
): Promise<KoalaMemoryIndexReport[]> {
  const spaces = await runAsSystem("koala memory index: every space", () =>
    deps.prisma.space.findMany({ select: { id: true }, orderBy: { id: "asc" } }),
  );
  const reports: KoalaMemoryIndexReport[] = [];
  for (const space of spaces) {
    try {
      reports.push(await koalaIndexSpaceMemory(deps, space.id, options));
    } catch (error) {
      getLogger().error("koala memory index: a space could not be indexed", error, {
        spaceId: space.id,
      });
    }
  }
  return reports;
}

export const KOALA_MEMORY_INDEX_EVERY_MS = 60_000;

/**
 * The index pass as background work: at most one at a time, at most once a minute. `next` is
 * the housekeeping that was already there, which always runs.
 */
export function koalaMemoryIndexSweeper(
  deps: KoalaMemoryIndexDeps,
  next?: () => Promise<void>,
  every = KOALA_MEMORY_INDEX_EVERY_MS,
) {
  let last = 0;
  let running: Promise<unknown> | undefined;
  return async () => {
    try {
      if (!running && Date.now() - last >= every) {
        last = Date.now();
        running = koalaIndexMemory(deps)
          .catch((error) => getLogger().error("koala memory index sweep", error))
          .finally(() => {
            running = undefined;
          });
        await running;
      }
    } finally {
      await next?.();
    }
  };
}
