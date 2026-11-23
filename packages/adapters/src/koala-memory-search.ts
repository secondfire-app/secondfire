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
import type {
  KoalaMemoryIndexSignature,
  KoalaMemoryPieceRow,
  KoalaMemoryVisibility,
  PrismaClient,
} from "@rakazo/db";
import {
  GUEST_ROLE,
  koalaMemoryIndexPieces,
  koalaMemoryIndexSignature,
  koalaMemoryVisibility,
  koalaText,
  koalaVisibleMemoryPieceIds,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaMemoryFingerprints } from "./koala-fingerprint-service.js";

/**
 * Koala fork, memoria: ricerca unica (23/11/2026). One point, on the server, that searches
 * every deposit (chats, sheets, agents' notes, practices) by meaning and by words, and gives
 * back sources: deposit, title, who, when, a fragment, a direct link.
 *
 * Permissions do not widen. A search does three things in the caller's own database context:
 * 1. asks the database what the person may read, as sets (koalaMemoryVisibility): the chats
 *    with the moment each is read from, the note documents, the practices, the sheet folders.
 *    Only pieces inside those sets are ordered;
 * 2. asks the database, row by row, whether the person may see the pieces of the places it is
 *    about to return (koalaVisibleMemoryPieceIds): row-level security checks each against its
 *    own source. A place with a piece that is not confirmed is dropped;
 * 3. reads chat messages and notes again from the sources themselves, in the same context.
 * A place the person cannot read is dropped at 1, 2 or 3 and is never told apart from one that
 * is not there. The index of a space is kept in memory, read as the system, never shown as it is.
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

/** A message next to an opened one: itself a source, shown whole when it is short enough. */
export type KoalaMemoryNeighbour = {
  source: KoalaMemorySource;
  text: string;
  /** The whole message is in `text`: whoever read it has read the source. */
  whole: boolean;
};
export type KoalaMemoryOpened = KoalaMemorySource & {
  text: string;
  /** For a chat message: the messages around it, each a source of its own. */
  before?: KoalaMemoryNeighbour[];
  after?: KoalaMemoryNeighbour[];
  /** Messages of the chat after the last one shown. */
  moreAfter?: number;
};

export type KoalaMemorySearchDeps = {
  prisma: PrismaClient;
  fingerprints?: KoalaMemoryFingerprints | null;
  /** The one space the sheets of the «Memoria» page belong to; absent, no sheet is ever found. */
  sheets?: { spaceId: string } | null;
  /** Set by the search itself: the client outside the person's transaction, for system reads. */
  system?: PrismaClient;
};

export const KOALA_MEMORY_SEARCH_LIMIT = 10;
const SNIPPET = 240;
/** Characters of a neighbouring message that are shown; a longer one is cut and says so. */
const NEIGHBOUR = 600;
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
  /** The folders of the indexed sheets: the folder rule is asked for these. */
  folders: string[];
  names?: Names;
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
  const folders = [
    ...new Set(
      [...places.values()].flatMap((place) => (place.row.folder ? [place.row.folder] : [])),
    ),
  ];
  return { signature, checkedAt: Date.now(), places, folders } satisfies SpaceIndex;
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

/**
 * Everything a search reads as the person, in one transaction of the caller's context: one
 * connection, the person's settings applied once, however many questions the search asks.
 */
function asPerson<T>(
  deps: KoalaMemorySearchDeps,
  work: (scoped: KoalaMemorySearchDeps) => Promise<T>,
): Promise<T> {
  return deps.prisma.$transaction(
    (tx) => work({ ...deps, prisma: tx as unknown as PrismaClient, system: deps.prisma }),
    { timeout: 30_000 },
  );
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

type Visible = { index: SpaceIndex; places: Place[]; rights: KoalaMemoryVisibility };

/** Whether the person reads the whole chat: only then a message is searched with its neighbours. */
const wholeChat = (rights: KoalaMemoryVisibility, threadId: string | null) =>
  Boolean(threadId && rights.chats[threadId] === "-infinity");

function readableChatPiece(rights: KoalaMemoryVisibility, row: KoalaMemoryPieceRow) {
  const since = row.threadId ? rights.chats[row.threadId] : undefined;
  if (since === undefined) return false;
  return since === "-infinity" || row.createdAt.getTime() >= Date.parse(`${since}Z`);
}

/** Step 1 of a search, inside the caller's context: the places inside what the person may read. */
async function visiblePlaces(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  index: SpaceIndex,
): Promise<Visible> {
  const withSheets = await sheetsOpen(deps, actor);
  const rights = await koalaMemoryVisibility(
    deps.prisma,
    actor.spaceId,
    withSheets ? index.folders : [],
  );
  const places = [...index.places.values()].filter((place) => {
    const row = place.row;
    if (place.deposit === "chat") return readableChatPiece(rights, row);
    if (place.deposit === "appunti") return rights.documents.has(row.documentId ?? "");
    if (place.deposit === "pratica") return rights.practices.has(row.practiceId ?? "");
    return withSheets && rights.folders.has(row.folder ?? "");
  });
  return { index, places, rights };
}

/** Step 2: of these places, the ones whose every piece the database lets the person see. */
async function confirmed(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  places: readonly Place[],
): Promise<Place[]> {
  if (!places.length) return [];
  const seen = await koalaVisibleMemoryPieceIds(
    deps.prisma,
    actor.spaceId,
    places.flatMap((place) => place.pieceIds),
  );
  return places.filter((place) => place.pieceIds.every((id) => seen.has(id)));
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
 * Names shown next to a source: of chats, agents, people and practices. Read as the system,
 * only for places the database has just confirmed to the person, and kept with the index in
 * memory for a few minutes: a name is the same for everyone who may see the place.
 */
type Names = {
  loadedAt: number;
  users: Map<string, string>;
  bots: Map<string, string>;
  chats: Map<
    string,
    { botId: string | null; groupId: string | null; title: string | null; group: string | null }
  >;
  practices: Map<string, string>;
};
const NAMES_FOR_MS = 5 * 60_000;
const emptyNames = (): Names => ({
  loadedAt: Date.now(),
  users: new Map(),
  bots: new Map(),
  chats: new Map(),
  practices: new Map(),
});

async function names(
  system: PrismaClient,
  spaceId: string,
  index: SpaceIndex,
  places: readonly Place[],
): Promise<Names> {
  if (!index.names || Date.now() - index.names.loadedAt > NAMES_FOR_MS) index.names = emptyNames();
  const held = index.names;
  const missing = <Key>(known: Map<Key, unknown>, wanted: Array<Key | null | undefined>) => [
    ...new Set(wanted.filter((id): id is Key => id != null && !known.has(id))),
  ];
  const threads = missing(
    held.chats,
    places.map((place) => place.row.threadId),
  );
  const practices = missing(
    held.practices,
    places.map((place) => place.row.practiceId),
  );
  const users = missing(
    held.users,
    places.map((place) => place.row.authorUserId),
  );
  if (threads.length || practices.length || users.length)
    await runAsSystem(
      "koala memory search: names of places the person was confirmed to see",
      async () => {
        if (threads.length) {
          const rows = await system.$queryRaw<
            Array<{
              id: string;
              botId: string | null;
              groupId: string | null;
              title: string | null;
              group: string | null;
            }>
          >`SELECT t.id, t."botId", t."groupId", c.title, g.name AS "group"
          FROM threads t LEFT JOIN koala_chats c ON c."threadId" = t.id
          LEFT JOIN chat_groups g ON g.id = t."groupId"
          WHERE t."spaceId" = ${spaceId} AND t.id = ANY(${threads}::text[])`;
          for (const row of rows) {
            const title = await koalaText(system, "koala_chats", row.id, spaceId).open(
              "title",
              row.title,
            );
            held.chats.set(row.id, { ...row, title: title?.trim() || null });
          }
        }
        if (practices.length) {
          // With the client's name, when the practice has one: a fact of a practice read alone
          // does not say whose contract it is (seen in the measure of 23/11: the penalty of one
          // supplier given as another's).
          const rows = await system.$queryRaw<
            Array<{ id: string; title: string; clientId: string | null; client: string | null }>
          >`
          SELECT p.id, p.title, p."clientId", c.name AS client
          FROM koala_practices p
          LEFT JOIN koala_clients c ON c.id = p."clientId" AND c."spaceId" = p."spaceId"
          WHERE p."spaceId" = ${spaceId} AND p.id = ANY(${practices}::text[])`;
          for (const row of rows) {
            const title = await koalaText(system, "koala_practices", row.id, spaceId).open(
              "title",
              row.title,
            );
            const client =
              row.clientId && row.client !== null
                ? await koalaText(system, "koala_clients", row.clientId, spaceId).open(
                    "name",
                    row.client,
                  )
                : null;
            held.practices.set(row.id, client?.trim() ? `${client.trim()} · ${title}` : title);
          }
        }
        if (users.length)
          for (const user of await system.user.findMany({
            where: { id: { in: users } },
            select: { id: true, name: true },
          }))
            held.users.set(user.id, user.name);
      },
    );
  const bots = missing(held.bots, [
    ...places.map((place) => place.row.botId),
    ...places.map((place) => held.chats.get(place.row.threadId ?? "")?.botId),
  ]);
  if (bots.length)
    for (const bot of await runAsSystem(
      "koala memory search: names of the agents of confirmed places",
      () =>
        system.bot.findMany({
          where: { id: { in: bots }, spaceId },
          select: { id: true, name: true },
        }),
    ))
      held.bots.set(bot.id, bot.name);
  return held;
}

/**
 * Step 2: the places about to be returned. The database confirms each of their pieces against
 * its own source, in the caller's context; what it does not confirm is left out. The words
 * come from the index, which follows its sources: a changed message leaves it at once (a
 * trigger), a deleted source takes its pieces with it, the sweep reads the rest again.
 */
async function present(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  index: SpaceIndex,
  candidates: readonly Place[],
): Promise<Map<string, Presented>> {
  const places = await confirmed(deps, actor, candidates);
  const held = await names(deps.system ?? deps.prisma, actor.spaceId, index, places);
  const out = new Map<string, Presented>();
  for (const place of places) {
    const row = place.row;
    const when = row.createdAt.toISOString();
    if (place.deposit === "chat") {
      const chat = held.chats.get(row.threadId!);
      const withName = chat?.groupId ? chat.group : chat?.botId ? held.bots.get(chat.botId) : null;
      out.set(place.key, {
        key: place.key,
        deposit: "chat",
        title: chat?.title
          ? withName
            ? `${chat.title} (${withName})`
            : chat.title
          : withName
            ? `Chat con ${withName}`
            : "Chat",
        who: row.authorUserId
          ? (held.users.get(row.authorUserId) ?? null)
          : (row.botId && held.bots.get(row.botId)) || "Agente",
        when,
        link: {
          kind: "message",
          threadId: row.threadId!,
          messageId: row.messageId!,
          seq: row.seq!,
          botId: chat?.botId ?? null,
          groupId: chat?.groupId ?? null,
        },
        text: place.texts.join("\n"),
      });
    } else if (place.deposit === "appunti") {
      const agent = row.botId ? (held.bots.get(row.botId) ?? null) : null;
      out.set(place.key, {
        key: place.key,
        deposit: "appunti",
        title: agent ? `Appunti di ${agent}` : `Appunti: ${row.title ?? ""}`,
        who: agent,
        when,
        link: {
          kind: "note",
          documentId: row.documentId!,
          botId: row.botId,
          path: row.title ?? "",
          line: row.line!,
        },
        text: place.texts.join("\n"),
      });
    } else if (place.deposit === "foglio") {
      out.set(place.key, {
        key: place.key,
        deposit: "foglio",
        title: row.title ?? row.path!,
        who: row.author,
        when,
        link: { kind: "sheet", path: row.path! },
        text: place.texts.join("\n\n"),
      });
    } else {
      const practice = held.practices.get(row.practiceId!);
      if (practice === undefined) continue;
      const [item, id] = row.factId
        ? (["fact", row.factId] as const)
        : row.passageId
          ? (["passage", row.passageId] as const)
          : (["episode", row.episodeId!] as const);
      out.set(place.key, {
        key: place.key,
        deposit: "pratica",
        title: row.title ? `${practice}: ${row.title}` : practice,
        who: null,
        when,
        link: { kind: "practice", practiceId: row.practiceId!, item, id },
        text: place.texts.join("\n"),
      });
    }
  }
  return out;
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
    const [index, question] = await Promise.all([
      spaceIndex(deps.prisma, actor.spaceId),
      query ? questionVector(deps, actor, query) : Promise.resolve(null),
    ]);
    const mode = question ? ("significato" as const) : ("parole" as const);
    if (!query) return { sources: [], mode };
    return asPerson(deps, (scoped) =>
      searchAsPerson(scoped, actor, index, question, query, input, limit),
    );
  });
}

async function searchAsPerson(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  index: SpaceIndex,
  question: Float32Array | null,
  query: string,
  input: KoalaMemorySearchInput,
  limit: number,
): Promise<KoalaMemorySearchResult> {
  {
    const mode = question ? ("significato" as const) : ("parole" as const);
    const visible = await visiblePlaces(deps, actor, index);
    const places = visible.places.filter((place) => {
      if (input.deposit && place.deposit !== input.deposit) return false;
      const said = day(place.row.createdAt);
      return !(input.from && said < input.from) && !(input.to && said > input.to);
    });
    const byWords = koalaMemoryWordsRank(
      query,
      places.flatMap((place) =>
        // With its neighbours only where the person reads the whole chat: a neighbour they
        // cannot read never moves the order.
        place.window && wholeChat(visible.rights, place.row.threadId) ? place.window : place.rank,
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
      index,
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
    // «recenti» changes the order of the places found, never which places are found.
    const kept = sources.slice(0, limit);
    if (input.order === "recenti")
      kept.sort((a, b) => (b.when ?? "").localeCompare(a.when ?? "") || b.score - a.score);
    return { sources: kept, mode };
  }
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
  options: { before?: number; after?: number; neighbourChars?: number } = {},
): Promise<KoalaMemoryOpened | null> {
  return runAsTenant(actor, async () => {
    const index = await spaceIndex(deps.prisma, actor.spaceId);
    return asPerson(deps, (scoped) => openAsPerson(scoped, actor, index, key, options));
  });
}

async function openAsPerson(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  index: SpaceIndex,
  key: string,
  options: { before?: number; after?: number; neighbourChars?: number },
): Promise<KoalaMemoryOpened | null> {
  {
    const visible = await visiblePlaces(deps, actor, index);
    const place = visible.places.find((candidate) => candidate.key === key);
    if (!place) return null;
    const source = (await present(deps, actor, index, [place])).get(place.key);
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
    const shown = await present(deps, actor, index, [...earlier, ...later.slice(0, after)]);
    const chars = options.neighbourChars ?? NEIGHBOUR;
    const brief = (others: readonly Place[]) =>
      others.flatMap((other): KoalaMemoryNeighbour[] => {
        const read = shown.get(other.key);
        if (!read) return [];
        const { text, ...rest } = read;
        return [
          {
            source: { ...rest, snippet: cut(text, SNIPPET), score: 1 },
            text: cut(text, chars),
            whole: text.length <= chars,
          },
        ];
      });
    return {
      ...opened,
      before: brief(earlier),
      after: brief(later.slice(0, after)),
      moreAfter: Math.max(0, later.length - after),
    };
  }
}
