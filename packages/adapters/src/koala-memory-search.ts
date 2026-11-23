import type { KoalaMemoryDeposit, KoalaMemoryRanked, KoalaMemoryRankPiece } from "@rakazo/core";
import {
  KOALA_MEMORY_RANK_PLACES,
  koalaDecodeFingerprint,
  koalaItalianTerms,
  koalaMemoryFuse,
  koalaMemoryMeaningRank,
  koalaMemoryPieces,
  koalaMemoryWordsRank,
  koalaNormalizeFingerprint,
} from "@rakazo/core";
import type { KoalaMemoryIndexSignature, KoalaMemoryPieceRow, PrismaClient } from "@rakazo/db";
import {
  GUEST_ROLE,
  getKoalaPractice,
  koalaMemoryIndexPieces,
  koalaMemoryIndexSignature,
  koalaPracticeMemoryItems,
  koalaText,
  koalaVisibleMemoryPieceIds,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaMemoryFingerprints } from "./koala-fingerprint-service.js";
import { koalaMemoryMessageText } from "./koala-memory-index.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). One point, on the server, that searches
 * every deposit (chats, sheets, agents' notes, practices) by meaning and by words, and gives
 * back sources: deposit, title, who, when, a fragment, a direct link.
 *
 * Permissions do not widen. A search does three things in the caller's own database context:
 * 1. asks the database which pieces of the index the person may see (row-level security: the
 *    barriers of chats, agents, notes, practices and sheet folders);
 * 2. orders only those pieces;
 * 3. reads again, from the sources themselves, the places it is about to return. A place the
 *    person cannot read is dropped at 1 or at 3 and is never told apart from one that is not
 *    there.
 * The index of a space is kept in memory, read as the system and never shown as it is.
 */
export type KoalaMemoryActor = { spaceId: string; userId: string; botId?: string };

export type KoalaMemoryLink =
  | {
      kind: "message";
      threadId: string;
      messageId: string;
      seq: number;
      botId: string | null;
      groupId: string | null;
    }
  | { kind: "sheet"; path: string }
  | { kind: "note"; documentId: string; botId: string | null; path: string; line: number }
  | { kind: "practice"; practiceId: string; item: "fact" | "passage" | "episode"; id: string };

export type KoalaMemorySource = {
  /** The place, as `apri_fonte` and the links name it. */
  key: string;
  deposit: KoalaMemoryDeposit;
  title: string;
  who: string | null;
  /** ISO moment of the source. */
  when: string | null;
  snippet: string;
  link: KoalaMemoryLink;
  score: number;
  /** For a chat message: how many messages the person can read after it in the same chat. */
  later?: number;
};

export type KoalaMemorySearchInput = {
  query: string;
  deposit?: KoalaMemoryDeposit;
  /** Only sources from this day on, «2026-10-01», and up to this day. */
  from?: string;
  to?: string;
  limit?: number;
  /** `recenti`: among the places found, the newest first. */
  order?: "rilevanza" | "recenti";
};
export type KoalaMemorySearchResult = {
  sources: KoalaMemorySource[];
  /** `significato`: words and meaning together. `parole`: the fingerprint service did not answer. */
  mode: "significato" | "parole";
};

export type KoalaMemoryOpened = KoalaMemorySource & {
  text: string;
  /** For a chat message: the messages around it, cut short, each with its own key. */
  before?: Array<{ key: string; who: string | null; when: string | null; text: string }>;
  after?: Array<{ key: string; who: string | null; when: string | null; text: string }>;
  /** Messages of the chat after the last one shown. */
  moreAfter?: number;
};

export type KoalaMemorySheetInfo = {
  title: string;
  saidBy: string | null;
  saidAt: string | null;
  updatedAt: string;
};

export type KoalaMemorySearchDeps = {
  prisma: PrismaClient;
  fingerprints?: KoalaMemoryFingerprints | null;
  /**
   * The sheets and their one space. `permitted` is the sheets' own reading rule for a person
   * (koalaMemoryFiles): present where the files are at hand (the API). Without it the folder
   * rule of the database decides alone.
   */
  sheets?: {
    spaceId: string;
    permitted?(actor: KoalaMemoryActor): Promise<Map<string, KoalaMemorySheetInfo>>;
  } | null;
};

export const KOALA_MEMORY_SEARCH_LIMIT = 10;
const SNIPPET = 240;
const NEIGHBOUR = 240;
/** How long an index in memory is used before its size and last change are read again. */
const SIGNATURE_EVERY_MS = 5_000;

type Place = {
  key: string;
  deposit: KoalaMemoryDeposit;
  /** Its first row: the references are the same on every piece. */
  row: KoalaMemoryPieceRow;
  pieceIds: string[];
  texts: string[];
  /** One entry per piece: for meaning, and for words outside chats. */
  rank: KoalaMemoryRankPiece[];
  /** Chats, by words: the message with the one before and the one after. */
  window?: KoalaMemoryRankPiece[];
};
type SpaceIndex = {
  signature: KoalaMemoryIndexSignature;
  checkedAt: number;
  places: Map<string, Place>;
};

const sameSignature = (a: KoalaMemoryIndexSignature, b: KoalaMemoryIndexSignature) =>
  a.pieces === b.pieces &&
  a.fingerprints === b.fingerprints &&
  (a.latest?.getTime() ?? 0) === (b.latest?.getTime() ?? 0);

function build(rows: readonly KoalaMemoryPieceRow[], signature: KoalaMemoryIndexSignature) {
  const places = new Map<string, Place>();
  for (const row of rows) {
    let place = places.get(row.sourceKey);
    if (!place) {
      place = { key: row.sourceKey, deposit: row.deposit, row, pieceIds: [], texts: [], rank: [] };
      places.set(row.sourceKey, place);
    }
    place.pieceIds.push(row.id);
    place.texts.push(row.text);
    place.rank.push({
      place: row.sourceKey,
      terms: koalaItalianTerms(row.text),
      ...(row.fingerprint
        ? { vector: koalaNormalizeFingerprint(koalaDecodeFingerprint(row.fingerprint)) }
        : {}),
    });
  }
  const threads = new Map<string, Place[]>();
  for (const place of places.values()) {
    if (place.deposit !== "chat" || !place.row.threadId) continue;
    threads.set(place.row.threadId, [...(threads.get(place.row.threadId) ?? []), place]);
  }
  for (const messages of threads.values()) {
    messages.sort((a, b) => (a.row.seq ?? 0) - (b.row.seq ?? 0));
    for (const [index, message] of messages.entries()) {
      const text = [messages[index - 1], message, messages[index + 1]]
        .flatMap((part) => (part ? [part.texts.join("\n")] : []))
        .join("\n");
      message.window = koalaMemoryPieces(text).map((piece) => ({
        place: message.key,
        terms: koalaItalianTerms(piece),
      }));
    }
  }
  return { signature, checkedAt: Date.now(), places } satisfies SpaceIndex;
}

const caches = new WeakMap<object, Map<string, Promise<SpaceIndex>>>();

/** The index of a space in memory: loaded once, loaded again only when the stored index changed. */
async function spaceIndex(prisma: PrismaClient, spaceId: string): Promise<SpaceIndex> {
  let cache = caches.get(prisma);
  if (!cache) {
    cache = new Map();
    caches.set(prisma, cache);
  }
  const load = async () =>
    build(
      await koalaMemoryIndexPieces(prisma, spaceId),
      await koalaMemoryIndexSignature(prisma, spaceId),
    );
  const held = cache.get(spaceId);
  if (!held) {
    const loading = load();
    cache.set(spaceId, loading);
    loading.catch(() => cache.delete(spaceId));
    return loading;
  }
  const index = await held;
  if (Date.now() - index.checkedAt < SIGNATURE_EVERY_MS) return index;
  const signature = await koalaMemoryIndexSignature(prisma, spaceId);
  if (sameSignature(signature, index.signature)) {
    index.checkedAt = Date.now();
    return index;
  }
  if (cache.get(spaceId) !== held) return cache.get(spaceId)!;
  const loading = load();
  cache.set(spaceId, loading);
  loading.catch(() => cache.delete(spaceId));
  return loading;
}

/** For tests and the index command: forget what is held in memory. */
export function koalaForgetMemorySearchCache(prisma: PrismaClient) {
  caches.delete(prisma);
}

/** The sheets' own rule: the one space of the sheets, a member of it, never a guest. */
async function sheetsOpen(deps: KoalaMemorySearchDeps, actor: KoalaMemoryActor) {
  if (!deps.sheets || deps.sheets.spaceId !== actor.spaceId) return false;
  const member = await deps.prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: actor.spaceId, userId: actor.userId } },
    select: { role: true, member: { select: { role: true } } },
  });
  return Boolean(member && member.role !== GUEST_ROLE && member.member.role !== GUEST_ROLE);
}

/** Chats the person reads only from a moment on: there a message is searched alone. */
async function partialThreads(prisma: PrismaClient): Promise<Set<string> | "unknown"> {
  try {
    const [row] = await prisma.$queryRaw<Array<{ windows: Record<string, string> | null }>>`
      SELECT koala_chats_read_windows() AS windows`;
    return new Set(
      Object.entries(row?.windows ?? {}).flatMap(([thread, since]) =>
        since === "-infinity" ? [] : [thread],
      ),
    );
  } catch (error) {
    getLogger().warn("koala memory search: reading windows not available", { error });
    return "unknown";
  }
}

type Visible = {
  index: SpaceIndex;
  places: Place[];
  partial: Set<string> | "unknown";
  sheets: Map<string, KoalaMemorySheetInfo> | null;
};

/** Steps 1 of a search, inside the caller's context: the places whose every piece they may see. */
async function visiblePlaces(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
): Promise<Visible> {
  const index = await spaceIndex(deps.prisma, actor.spaceId);
  const [ids, partial, withSheets] = await Promise.all([
    koalaVisibleMemoryPieceIds(deps.prisma, actor.spaceId),
    partialThreads(deps.prisma),
    sheetsOpen(deps, actor),
  ]);
  const sheets = withSheets && deps.sheets?.permitted ? await deps.sheets.permitted(actor) : null;
  const places = [...index.places.values()].filter((place) => {
    if (!place.pieceIds.every((id) => ids.has(id))) return false;
    if (place.deposit !== "foglio") return true;
    if (!withSheets) return false;
    return sheets ? sheets.has(place.row.path ?? "") : true;
  });
  return { index, places, partial, sheets };
}

const day = (date: Date) => date.toISOString().slice(0, 10);
const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;

/** The piece of a place that speaks best for the question: its fragment. */
function fragment(place: Place, question: Float32Array | null, asked: ReadonlySet<string>) {
  let best = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [index, piece] of place.rank.entries()) {
    let score = 0;
    if (question && piece.vector && piece.vector.length === question.length)
      for (let at = 0; at < question.length; at++) score += piece.vector[at]! * question[at]!;
    else score = piece.terms.filter((term) => asked.has(term)).length;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  return place.texts[best] ?? "";
}

type Presented = Omit<KoalaMemorySource, "score" | "snippet"> & { text: string };

/**
 * Step 3: the places about to be returned, read again from their sources in the caller's
 * context. What cannot be read there is left out. Titles and names come from here.
 */
async function present(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  visible: Visible,
  places: readonly Place[],
): Promise<Map<string, Presented>> {
  const { prisma } = deps;
  const out = new Map<string, Presented>();
  const of = (deposit: KoalaMemoryDeposit) => places.filter((place) => place.deposit === deposit);

  const chat = of("chat");
  if (chat.length) {
    const messages = await prisma.message.findMany({
      where: {
        id: { in: chat.map((place) => place.row.messageId!) },
        thread: { spaceId: actor.spaceId },
      },
      select: {
        id: true,
        threadId: true,
        seq: true,
        role: true,
        blocks: true,
        botId: true,
        authorUserId: true,
        createdAt: true,
        thread: { select: { botId: true, groupId: true } },
      },
    });
    const names = await chatNames(prisma, actor, messages);
    for (const message of messages) {
      const text = koalaMemoryMessageText(message);
      if (!text) continue;
      const key = `message:${message.id}`;
      out.set(key, {
        key,
        deposit: "chat",
        title: names.title(message.threadId, message.thread.botId, message.thread.groupId),
        who: names.who(message),
        when: message.createdAt.toISOString(),
        link: {
          kind: "message",
          threadId: message.threadId,
          messageId: message.id,
          seq: message.seq,
          botId: message.thread.botId,
          groupId: message.thread.groupId,
        },
        text,
      });
    }
  }

  const notes = of("appunti");
  if (notes.length) {
    const documents = await prisma.memoryDocument.findMany({
      where: {
        spaceId: actor.spaceId,
        id: { in: [...new Set(notes.map((place) => place.row.documentId!))] },
      },
      select: { id: true, botId: true, path: true, content: true, updatedAt: true },
    });
    const byId = new Map(documents.map((document) => [document.id, document]));
    const bots = await botNames(
      prisma,
      documents.flatMap((document) => (document.botId ? [document.botId] : [])),
    );
    for (const place of notes) {
      const document = byId.get(place.row.documentId!);
      const line = place.row.line!;
      const text = document?.content
        .split("\n")
        [line - 1]?.replace(/^\s*[-*]\s+/, "")
        .trim();
      // A line that changed since the index read it is not shown with its old words.
      if (!document || !text || (place.texts.length === 1 && text !== place.texts[0])) continue;
      const agent = document.botId ? (bots.get(document.botId) ?? null) : null;
      out.set(place.key, {
        key: place.key,
        deposit: "appunti",
        title: agent ? `Appunti di ${agent}` : `Appunti: ${document.path}`,
        who: agent,
        when: document.updatedAt.toISOString(),
        link: {
          kind: "note",
          documentId: document.id,
          botId: document.botId,
          path: document.path,
          line,
        },
        text,
      });
    }
  }

  for (const place of of("foglio")) {
    const path = place.row.path!;
    const info = visible.sheets?.get(path);
    if (visible.sheets && !info) continue;
    out.set(place.key, {
      key: place.key,
      deposit: "foglio",
      title: info?.title ?? place.row.title ?? path,
      who: info?.saidBy ?? null,
      when: info?.updatedAt ?? place.row.createdAt.toISOString(),
      link: { kind: "sheet", path },
      text: place.texts.join("\n\n"),
    });
  }

  const practice = of("pratica");
  for (const practiceId of new Set(practice.map((place) => place.row.practiceId!))) {
    const found = await getKoalaPractice(prisma, actor, practiceId);
    if (!found) continue;
    const items = new Map(
      (await koalaPracticeMemoryItems(prisma, actor, { practiceId })).map((item) => [
        `${item.kind}:${item.id}`,
        item,
      ]),
    );
    for (const place of practice) {
      if (place.row.practiceId !== practiceId) continue;
      const item = items.get(place.key);
      if (!item) continue;
      out.set(place.key, {
        key: place.key,
        deposit: "pratica",
        title:
          item.kind === "passage"
            ? `${found.title}: ${item.passage.sourceTitle}, ${item.passage.locator}`
            : found.title,
        who: item.kind === "passage" ? item.passage.broughtByName : null,
        when: place.row.createdAt.toISOString(),
        link: { kind: "practice", practiceId, item: item.kind, id: item.id },
        text: item.text,
      });
    }
  }
  return out;
}

async function botNames(prisma: PrismaClient, ids: readonly string[]) {
  if (!ids.length) return new Map<string, string>();
  const bots = await prisma.bot.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, name: true },
  });
  return new Map(bots.map((bot) => [bot.id, bot.name]));
}

type ChatMessage = {
  threadId: string;
  role: string;
  botId: string | null;
  authorUserId: string | null;
  thread: { botId: string | null; groupId: string | null };
};

/** Names of the chats, agents and people of messages the person has just been allowed to read. */
async function chatNames(
  prisma: PrismaClient,
  actor: KoalaMemoryActor,
  messages: readonly ChatMessage[],
) {
  const bots = await botNames(
    prisma,
    messages.flatMap((message) =>
      [message.botId, message.thread.botId].flatMap((id) => (id ? [id] : [])),
    ),
  );
  const groupIds = [
    ...new Set(messages.flatMap((m) => (m.thread.groupId ? [m.thread.groupId] : []))),
  ];
  const groups = groupIds.length
    ? new Map(
        (
          await prisma.chatGroup.findMany({
            where: { id: { in: groupIds }, spaceId: actor.spaceId },
            select: { id: true, name: true },
          })
        ).map((group) => [group.id, group.name]),
      )
    : new Map<string, string>();
  const threadIds = [...new Set(messages.map((message) => message.threadId))];
  const titles = new Map<string, string>();
  const rows = await prisma.$queryRaw<Array<{ threadId: string; title: string | null }>>`
    SELECT "threadId", title FROM koala_chats WHERE "spaceId" = ${actor.spaceId}
      AND "threadId" = ANY(${threadIds}::text[])`;
  for (const row of rows) {
    const title = await koalaText(prisma, "koala_chats", row.threadId, actor.spaceId).open(
      "title",
      row.title,
    );
    if (title?.trim()) titles.set(row.threadId, title.trim());
  }
  const authorIds = [...new Set(messages.flatMap((m) => (m.authorUserId ? [m.authorUserId] : [])))];
  const people = authorIds.length
    ? new Map(
        (
          await runAsSystem(
            "koala memory search: names of the authors of messages the person may read",
            () =>
              prisma.user.findMany({
                where: { id: { in: authorIds } },
                select: { id: true, name: true },
              }),
          )
        ).map((user) => [user.id, user.name]),
      )
    : new Map<string, string>();
  return {
    title(threadId: string, botId: string | null, groupId: string | null) {
      const named = titles.get(threadId);
      const with_ = groupId ? groups.get(groupId) : botId ? bots.get(botId) : undefined;
      if (named) return with_ ? `${named} (${with_})` : named;
      return with_ ? `Chat con ${with_}` : "Chat";
    },
    who(message: ChatMessage) {
      if (message.role === "user")
        return (message.authorUserId && people.get(message.authorUserId)) || null;
      return (message.botId && bots.get(message.botId)) || "Agente";
    },
  };
}

async function questionVector(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  question: string,
): Promise<Float32Array | null> {
  if (!deps.fingerprints) return null;
  try {
    return koalaNormalizeFingerprint(await deps.fingerprints.ofQuestion(actor, question));
  } catch (error) {
    // Off, slow or refused: the search goes on by words and says so.
    getLogger().warn("koala memory search: no fingerprint for the question, words only", { error });
    return null;
  }
}

/** The single search. Runs in the caller's database context from start to end. */
export function koalaSearchMemory(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  input: KoalaMemorySearchInput,
): Promise<KoalaMemorySearchResult> {
  const query = input.query.trim().slice(0, 2_000);
  const limit = Math.min(Math.max(input.limit ?? KOALA_MEMORY_SEARCH_LIMIT, 1), 20);
  return runAsTenant(actor, async () => {
    const [visible, question] = await Promise.all([
      visiblePlaces(deps, actor),
      query ? questionVector(deps, actor, query) : Promise.resolve(null),
    ]);
    const mode = question ? ("significato" as const) : ("parole" as const);
    if (!query) return { sources: [], mode };
    const places = visible.places.filter((place) => {
      if (input.deposit && place.deposit !== input.deposit) return false;
      const said = day(place.row.createdAt);
      return !(input.from && said < input.from) && !(input.to && said > input.to);
    });
    const byWords = koalaMemoryWordsRank(
      query,
      places.flatMap((place) =>
        place.window &&
        visible.partial !== "unknown" &&
        !visible.partial.has(place.row.threadId ?? "")
          ? place.window
          : place.rank,
      ),
    );
    const ranked: KoalaMemoryRanked[] = question
      ? koalaMemoryFuse(
          byWords,
          koalaMemoryMeaningRank(
            question,
            places.flatMap((place) => place.rank),
          ),
        )
      : byWords.slice(0, KOALA_MEMORY_RANK_PLACES);
    const found = ranked.map((hit) => ({ place: visible.index.places.get(hit.place)!, hit }));
    const shown = await present(
      deps,
      actor,
      visible,
      found.map(({ place }) => place),
    );
    const asked = new Set(koalaItalianTerms(query));
    const sources = found.flatMap(({ place, hit }): KoalaMemorySource[] => {
      const source = shown.get(place.key);
      if (!source) return [];
      const { text, ...rest } = source;
      const best = place.deposit === "chat" ? text : fragment(place, question, asked);
      const later =
        place.deposit === "chat"
          ? visible.places.filter(
              (other) =>
                other.deposit === "chat" &&
                other.row.threadId === place.row.threadId &&
                other.row.seq! > place.row.seq!,
            ).length
          : undefined;
      return [
        {
          ...rest,
          snippet: cut(best, SNIPPET),
          score: hit.score,
          ...(later === undefined ? {} : { later }),
        },
      ];
    });
    if (input.order === "recenti")
      sources.sort((a, b) => (b.when ?? "").localeCompare(a.when ?? "") || b.score - a.score);
    return { sources: sources.slice(0, limit), mode };
  });
}

/**
 * Opens one place whole. For a chat message it also gives the two messages before and, after
 * it, the chat as far as `after` messages: how a thing ended is at the end of its chat.
 * A place the caller cannot read, and one that does not exist, both give null.
 */
export function koalaOpenMemorySource(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  key: string,
  options: { before?: number; after?: number } = {},
): Promise<KoalaMemoryOpened | null> {
  return runAsTenant(actor, async () => {
    const visible = await visiblePlaces(deps, actor);
    const place = visible.places.find((candidate) => candidate.key === key);
    if (!place) return null;
    const source = (await present(deps, actor, visible, [place])).get(place.key);
    if (!source) return null;
    const opened: KoalaMemoryOpened = { ...source, snippet: cut(source.text, SNIPPET), score: 1 };
    if (place.deposit !== "chat") return opened;
    const seq = place.row.seq!;
    const [before, after] = [options.before ?? 2, options.after ?? 12];
    // The same chat, in the caller's context: the reading window of the chat applies here too.
    const around = [...visible.places]
      .filter((other) => other.deposit === "chat" && other.row.threadId === place.row.threadId)
      .sort((a, b) => a.row.seq! - b.row.seq!);
    const earlier = around.filter((other) => other.row.seq! < seq).slice(-before);
    const later = around.filter((other) => other.row.seq! > seq);
    const shown = await present(deps, actor, visible, [...earlier, ...later.slice(0, after)]);
    const brief = (others: readonly Place[]) =>
      others.flatMap((other) => {
        const read = shown.get(other.key);
        return read
          ? [{ key: read.key, who: read.who, when: read.when, text: cut(read.text, NEIGHBOUR) }]
          : [];
      });
    return {
      ...opened,
      before: brief(earlier),
      after: brief(later.slice(0, after)),
      moreAfter: Math.max(0, later.length - after),
    };
  });
}
