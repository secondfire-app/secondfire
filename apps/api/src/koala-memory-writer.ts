import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import { koalaWriterToolFromOutside } from "@rakazo/adapters";
import { MEMORY_INDEX_PATH, ToolHistorySchema } from "@rakazo/contracts";
import type {
  KoalaWriterDeposit,
  KoalaWriterDocumentLine,
  KoalaWriterPiece,
  KoalaWriterResult,
} from "@rakazo/core";
import {
  koalaCleaningDay,
  koalaWriterDocumentApply,
  koalaWriterDocumentLines,
  koalaWriterPass,
} from "@rakazo/core";
import type {
  KoalaMemoryWriterJob,
  KoalaWriterChat,
  KoalaWriterModelChoice,
  PrismaClient,
} from "@rakazo/db";
import {
  claimKoalaMemoryWriter,
  failKoalaMemoryWriter,
  finishKoalaMemoryWriter,
  forgetKoalaCleanedMemoryPlaces,
  KOALA_WRITER_GUEST,
  KOALA_WRITER_NO_LENDER,
  KOALA_WRITER_NO_MODEL,
  koalaMemoryWriterNotes,
  koalaMemoryWriterSetting,
  koalaWriterChat,
  koalaWriterModelAvailable,
  readKoalaMemoryWriterNotes,
  runAsSystem,
  storedMessageBlocks,
  withTransactionRetry,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { commitMemoryInTransaction } from "@rakazo/memory";
import { koalaStaleNotePlaces } from "./koala-memory-cleaning.js";
import type { KoalaKeeperModel } from "./koala-memory-keeper.js";
import { runKoalaMemoryWriterPreviews } from "./koala-memory-writer-preview.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental. One pass over one
 * chat that went quiet: read the messages after the mark, ask the model, write the lines into the
 * memory documents the chat's readers allow, move the mark. Everything is written in one
 * transaction with the mark, or nothing is.
 *
 * The writer works as the service, never as a person: who reads the chat is computed on the
 * database (`koalaWriterChat`), and the rule of the walls is in `packages/core/src/
 * koala-memory-writer`. The company model confirmed for the office runs through Koala Gateway without tools.
 */
export type KoalaWriterModelScope = {
  userId: string;
  spaceId: string;
  botId?: string;
  choice: KoalaWriterModelChoice & { provider: string };
};
export type KoalaMemoryWriterDeps = {
  prisma: PrismaClient;
  /** Only the explicitly assigned connection and model may fund this pass. */
  model: (scope: KoalaWriterModelScope) => Promise<KoalaKeeperModel | null>;
  now?: () => Date;
  callTimeoutMs?: number;
  /** A seam for the tests: runs right before the documents are saved. */
  beforeCommit?: () => Promise<void>;
};

/** Messages read in one pass; a longer conversation is read a part at a time. */
export const KOALA_WRITER_MESSAGES_PER_PASS = 60;
/** One message's text past this is cut: the writer remembers facts, not documents. */
export const KOALA_WRITER_PIECE_MAX_CHARS = 4000;
/** Calls to the model in one pass: one, one more for an answer that is not valid, one more when a
 * person saved a page meanwhile. */
export const KOALA_WRITER_CALLS_PER_PASS = 3;
const CALL_TIMEOUT_MS = 180_000;

type Stored = {
  key: string;
  kind: KoalaWriterDeposit["kind"];
  readers: readonly string[];
  scope: "bot" | "user";
  botId: string | null;
  path: string;
  /** The document as it was read; absent when it does not exist yet. */
  id?: string;
  content: string;
  revision: number;
  lines: KoalaWriterDocumentLine[];
};

/** Where the notes of one chat are kept: a document of the chat's agent, readable by who reads the chat. */
export const koalaWriterChatNotesPath = (threadId: string) =>
  `koala-use/${Buffer.from(threadId).toString("base64url")}/${MEMORY_INDEX_PATH}`;
const sameReaders = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((reader) => b.includes(reader));

/** The documents a pass on this chat may be offered. The rule of the walls picks among them. */
async function documents(prisma: PrismaClient, chat: KoalaWriterChat): Promise<Stored[]> {
  const wanted: Array<Omit<Stored, "id" | "content" | "revision" | "lines">> = [
    ...(chat.botId
      ? [
          {
            key: `chat:${chat.threadId}`,
            kind: "chat" as const,
            readers: chat.readers,
            scope: "bot" as const,
            botId: chat.botId,
            path: koalaWriterChatNotesPath(chat.threadId),
          },
        ]
      : []),
    {
      key: "comune",
      kind: "comune",
      readers: chat.members,
      scope: "user",
      botId: null,
      path: MEMORY_INDEX_PATH,
    },
    {
      key: "regole",
      kind: "regole",
      readers: chat.members,
      scope: "user",
      botId: null,
      path: "RULES.md",
    },
    // An agent the whole company sees has no deposit of its own: its facts are the company's.
    ...(chat.botId && !sameReaders(chat.agentReaders, chat.members)
      ? [
          {
            key: `agente:${chat.botId}`,
            kind: "agente" as const,
            readers: chat.agentReaders,
            scope: "bot" as const,
            botId: chat.botId,
            path: MEMORY_INDEX_PATH,
          },
        ]
      : []),
  ];
  return Promise.all(
    wanted.map(async (item) => {
      const found = await prisma.memoryDocument.findFirst({
        where: { spaceId: chat.spaceId, scope: item.scope, botId: item.botId, path: item.path },
        select: { id: true, content: true, revision: true, updatedAt: true },
      });
      const content = found?.content ?? "";
      return {
        ...item,
        ...(found ? { id: found.id } : {}),
        content,
        revision: found?.revision ?? 0,
        lines: koalaWriterDocumentLines(content, found?.updatedAt ?? new Date()),
      };
    }),
  );
}

const deposits = (stored: readonly Stored[]): KoalaWriterDeposit[] =>
  stored.map((item) => ({
    key: item.key,
    kind: item.kind,
    readers: item.readers,
    lines: item.lines.map(({ line }) => line),
  }));

/**
 * Whether a reply's tools brought in text from outside. A step whose tool the history does not
 * name any more counts as from outside, like every tool nobody has classified.
 */
function usedOutsideTool(
  blocks: ReturnType<typeof storedMessageBlocks>,
  stored: string | null,
): boolean {
  const steps = blocks.flatMap((block) => (block.kind === "steps" ? block.steps : []));
  if (!steps.length) return false;
  let tools: Array<string | null> = [];
  try {
    const parsed = stored ? ToolHistorySchema.safeParse(JSON.parse(stored)) : undefined;
    if (!parsed?.success) return true;
    tools = parsed.data.steps.map((step) => step?.tool ?? null);
  } catch {
    return true;
  }
  return tools.length < steps.length || tools.some((tool) => koalaWriterToolFromOutside(tool));
}

/** What people and agents said after the mark: text only, in the order it was written. */
async function conversation(prisma: PrismaClient, job: KoalaMemoryWriterJob) {
  const messages = await prisma.message.findMany({
    where: { threadId: job.threadId, seq: { gt: job.readSeq, lte: job.queuedSeq } },
    orderBy: { seq: "asc" },
    take: KOALA_WRITER_MESSAGES_PER_PASS,
    select: {
      id: true,
      seq: true,
      role: true,
      blocks: true,
      botId: true,
      authorUserId: true,
      createdAt: true,
      // Only the names of the tools the agent used: never what they returned.
      toolHistory: true,
    },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(messages.flatMap((message) => message.authorUserId ?? []))] } },
    select: { id: true, name: true },
  });
  const bots = await prisma.bot.findMany({
    where: { id: { in: [...new Set(messages.flatMap((message) => message.botId ?? []))] } },
    select: { id: true, name: true },
  });
  const personName = new Map(users.map((user) => [user.id, user.name] as const));
  const botName = new Map(bots.map((bot) => [bot.id, bot.name] as const));
  const pieces: KoalaWriterPiece[] = [];
  for (const message of messages) {
    // People and agents only: system notes are not what was said.
    if (message.role !== "user" && message.role !== "bot") continue;
    const blocks = storedMessageBlocks(message);
    // A delivery is a prompt sent to the agent, never something a person said in the chat.
    if (blocks.some((block) => block.kind === "delivery")) continue;
    const text = blocks
      .flatMap((block) =>
        block.kind === "text" && typeof block.text === "string" ? [block.text] : [],
      )
      .join("\n")
      .trim()
      .slice(0, KOALA_WRITER_PIECE_MAX_CHARS);
    if (!text) continue;
    if (message.role === "user" && message.authorUserId)
      pieces.push({
        from: "persona",
        name: personName.get(message.authorUserId) ?? "Persona",
        text,
      });
    else if (message.role === "bot")
      pieces.push({
        from: "agente",
        name: (message.botId && botName.get(message.botId)) || "Agente",
        text,
        // The agent used, in this turn, a tool that brings text from outside: what it says may
        // rest on an email, a web page, a file. Reading the company's own memory does not count.
        ...(usedOutsideTool(blocks, message.toolHistory) ? { external: true } : {}),
      });
  }
  // What an agent asked to keep: something the agent found, never what a person said.
  const notes = await koalaMemoryWriterNotes(prisma, job);
  const noteBots = await prisma.bot.findMany({
    where: { id: { in: [...new Set(notes.flatMap((note) => note.botId ?? []))] } },
    select: { id: true, name: true },
  });
  for (const note of notes)
    pieces.push({
      from: "agente",
      name: noteBots.find((bot) => bot.id === note.botId)?.name ?? "Agente",
      text: note.content.slice(0, KOALA_WRITER_PIECE_MAX_CHARS),
      ...(note.outside ? { external: true } : {}),
    });
  const last = messages.at(-1);
  return {
    pieces,
    noteIds: notes.map((note) => note.id),
    throughSeq: last?.seq ?? job.queuedSeq,
    day: koalaCleaningDay(last?.createdAt ?? new Date()),
    agent: [...botName.values()][0] ?? "agente",
  };
}

/** Saves what a pass wrote and moves the mark, together. A page saved meanwhile refuses it all. */
async function save(
  deps: KoalaMemoryWriterDeps,
  job: KoalaMemoryWriterJob,
  stored: readonly Stored[],
  result: KoalaWriterResult,
  pass: Parameters<typeof finishKoalaMemoryWriter>[2],
  throughSeq: number,
  owner: string,
  noteIds: readonly string[],
) {
  const now = (deps.now ?? (() => new Date()))();
  await withTransactionRetry(() =>
    deps.prisma.$transaction(async (tx) => {
      for (const [key, edits] of Object.entries(result.edits)) {
        const item = stored.find((candidate) => candidate.key === key);
        if (!item) throw new Error(`Koala memory writer: deposito sconosciuto ${key}`);
        const content = koalaWriterDocumentApply(item.content, item.lines, edits);
        if (content === item.content) continue;
        const saved = await commitMemoryInTransaction(
          tx,
          {
            scope: item.scope,
            ...(item.botId ? { botId: item.botId } : {}),
            path: item.path,
            content,
            expectedRevision: item.revision,
            // The writer's own mark on a revision: the chat it read, and no agent run.
            sourceThreadId: job.threadId,
          },
          {
            spaceId: job.spaceId,
            userId: owner,
            operationId: `koala-memory-writer:${job.threadId}`,
            traceId: `koala-memory-writer:${job.threadId}`,
            signal: new AbortController().signal,
          },
        );
        // The notes of a chat belong to who reads that chat, whatever the database calls it.
        if (item.kind === "chat" && !item.id)
          await tx.$executeRaw`
            INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
            VALUES ('memory',${saved.id},${job.spaceId},${item.botId},${job.threadId},NULL,true)
            ON CONFLICT (kind,"itemId") DO NOTHING`;
        // The search never finds a line the writer took away, not even for a minute.
        if (item.id)
          await forgetKoalaCleanedMemoryPlaces(
            tx,
            job.spaceId,
            koalaStaleNotePlaces(item.id, item.content, content),
          );
      }
      await readKoalaMemoryWriterNotes(tx, noteIds, now);
      await finishKoalaMemoryWriter(tx, job, pass, now, throughSeq);
    }),
  );
}

/**
 * One pass over one chat taken from the queue. It never throws for what a pass can meet (no
 * model, no answer, a page that keeps changing): it records the reason and the queue tries again.
 */
export async function runKoalaMemoryWriterPass(
  deps: KoalaMemoryWriterDeps,
  job: KoalaMemoryWriterJob,
  signal?: AbortSignal,
) {
  const now = deps.now ?? (() => new Date());
  const started = Date.now();
  const failed = (error: string, modelCalls = 0) =>
    failKoalaMemoryWriter(
      deps.prisma,
      job,
      { outcome: "failed", error, modelCalls, millis: Date.now() - started },
      now(),
    ).then((next) => ({ outcome: "failed" as const, next, error }));
  try {
    return await runAsSystem("koala memory writer: one pass over a chat", async () => {
      const setting = await koalaMemoryWriterSetting(deps.prisma, job.spaceId);
      if (
        !setting.enabled ||
        !setting.companyConnectionId ||
        !setting.companyModelId ||
        !setting.provider
      )
        return failed(KOALA_WRITER_NO_LENDER);
      const choice = {
        connectionId: setting.companyConnectionId,
        modelId: setting.companyModelId,
        provider: setting.provider,
      };
      const chat = await koalaWriterChat(deps.prisma, job);
      const empty = (outcome: "closed" | "nothing", throughSeq = job.queuedSeq) =>
        deps.prisma
          .$transaction((tx) =>
            finishKoalaMemoryWriter(
              tx,
              job,
              { outcome, millis: Date.now() - started },
              now(),
              throughSeq,
            ),
          )
          .then(() => ({ outcome }));
      // A chat nobody reads any more (deleted, or of a space left without people): nothing to do.
      if (!chat?.readers.length) return empty("closed");
      if (chat.readers.some((reader) => !chat.members.includes(reader)))
        return failed(KOALA_WRITER_GUEST);
      const said = await conversation(deps.prisma, job);
      if (!said.pieces.length) return empty("nothing", said.throughSeq);
      const allowed = async () => {
        const current = await koalaWriterChat(deps.prisma, job);
        return (
          current &&
          current.botId === chat.botId &&
          sameReaders(current.readers, chat.readers) &&
          sameReaders(current.members, chat.members) &&
          sameReaders(current.agentReaders, chat.agentReaders) &&
          (await koalaWriterModelAvailable(
            deps.prisma,
            job.spaceId,
            choice,
            current.readers,
            current.botId,
          ))
        );
      };
      if (!(await allowed())) return failed(KOALA_WRITER_NO_MODEL);
      const scope = {
        userId: chat.readers[0]!,
        spaceId: job.spaceId,
        ...(chat.botId ? { botId: chat.botId } : {}),
        choice,
      };
      // Our own names, which no line needs in front of it.
      const named = await deps.prisma.space.findUnique({
        where: { id: job.spaceId },
        select: { name: true, organization: { select: { name: true } } },
      });
      const own = [named?.name, named?.organization?.name].filter((name): name is string =>
        Boolean(name?.trim()),
      );
      let calls = 0;
      let sent = 0;
      // A page saved by a person between the last reading and the save: read again, once.
      for (let attempt = 0; attempt < 2; attempt++) {
        let stored = await documents(deps.prisma, chat);
        const result = await koalaWriterPass({
          chat: {
            key: chat.threadId,
            title: chat.kind === "attivita" ? "Attività dell'agente" : "Chat",
            readers: chat.readers,
            agent: said.agent,
            day: said.day,
            own,
          },
          pieces: said.pieces,
          deposits: deposits(stored),
          complete: async (prompt) => {
            if (!(await allowed())) throw new Error(KOALA_WRITER_NO_MODEL);
            const model = await deps.model(scope);
            // Decryption or an OAuth renewal may have yielded while a reader or grant changed.
            if (!model || !(await allowed())) throw new Error(KOALA_WRITER_NO_MODEL);
            sent++;
            return model.complete(
              prompt,
              AbortSignal.any(
                [signal, AbortSignal.timeout(deps.callTimeoutMs ?? CALL_TIMEOUT_MS)].filter(
                  (value): value is AbortSignal => Boolean(value),
                ),
              ),
            );
          },
          take: () => calls++ < KOALA_WRITER_CALLS_PER_PASS,
          reread: async () => {
            stored = await documents(deps.prisma, chat);
            return deposits(stored);
          },
        });
        const pass = {
          outcome: result.outcome,
          added: result.added,
          replaced: result.replaced,
          removed: result.removed,
          refused: result.refused.length,
          modelCalls: sent,
          millis: Date.now() - started,
        };
        if (result.outcome === "failed" || result.outcome === "budget")
          return failed(
            result.failure ?? "Lo scrittore ha finito le chiamate di questo passaggio.",
            sent,
          );
        try {
          await deps.beforeCommit?.();
          if (!(await allowed())) return failed(KOALA_WRITER_NO_MODEL, sent);
          await save(
            deps,
            job,
            stored,
            result,
            pass,
            said.throughSeq,
            setting.modelUserId ?? scope.userId,
            said.noteIds,
          );
          return { ...pass, model: `${choice.provider}/${choice.modelId}` };
        } catch (error) {
          if (!(error instanceof MemoryRevisionConflictError)) throw error;
        }
      }
      return failed("Una pagina è cambiata due volte mentre lo scrittore lavorava.", calls);
    });
  } catch (error) {
    getLogger().error("memory writer pass failed", error);
    // Never a word of the chat in the register: the kind of error only.
    return failed(error instanceof Error ? `Errore: ${error.name}` : "Errore").catch(() => ({
      outcome: "failed" as const,
      next: "retry" as const,
      error: "Errore",
    }));
  }
}

/** Chats taken in one beat: the others wait for the next, so one space never holds the server. */
export const KOALA_MEMORY_WRITER_PER_SWEEP = 5;
export const KOALA_MEMORY_WRITER_SWEEP_MS = 60_000;

/** One beat: the chats whose hour has come, one at a time. */
export function koalaMemoryWriterSweep(deps: KoalaMemoryWriterDeps) {
  return async (signal: AbortSignal) => {
    // The counts asked from the app first: a person is waiting for them.
    await runKoalaMemoryWriterPreviews(deps, signal);
    for (let taken = 0; taken < KOALA_MEMORY_WRITER_PER_SWEEP; taken++) {
      if (signal.aborted) return;
      const job = await claimKoalaMemoryWriter(deps.prisma, (deps.now ?? (() => new Date()))());
      if (!job) return;
      await runKoalaMemoryWriterPass(deps, job, signal);
    }
  };
}
