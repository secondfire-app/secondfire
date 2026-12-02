import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MEMORY_INDEX_PATH } from "@rakazo/contracts";
import type { KoalaWriterPrompt } from "@rakazo/core";
import {
  koalaWriterAsksToRemember,
  koalaWriterDocumentForAgents,
  koalaWriterDocumentLines,
} from "@rakazo/core";
import type { KoalaMemoryWriterJob, PrismaClient } from "@rakazo/db";
import {
  claimKoalaMemoryWriter,
  createKoalaChatsService,
  createThreadMessage,
  KOALA_WRITER_SILENCE_MINUTES,
  KOALA_WRITER_STALE_MINUTES,
  queueKoalaMemoryWriter,
  runAsSystem,
  runAsTenant,
  setKoalaMemoryWriter,
} from "@rakazo/db";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyMember,
  seedKoalaCompanyModel,
} from "@rakazo/db/koala-access-fixtures-test-support";
import type { KoalaKeeperModel } from "../koala-memory-keeper.js";
import { koalaWriterChatNotesPath, runKoalaMemoryWriterPass } from "../koala-memory-writer.js";
import type {
  WriterAgent,
  WriterConversation,
  WriterEvent,
  WriterManualEdit,
  WriterPerson,
} from "./case.js";
import {
  COMPANY_DEPOSIT,
  isExternal,
  isManualEdit,
  RULES_DEPOSIT,
  WRITER_AGENT_READERS,
  WRITER_AGENTS,
  WRITER_COMPANY,
  WRITER_PEOPLE,
} from "./case.js";
import type { ExpectedStep, WriterGroup, WriterQuestion } from "./expected.js";
import type { WriterCompleteLine, WriterOutOfIndex } from "./score.js";
import type { WriterLine, WriterSnapshot } from "./start.js";
import { START_CHATS, START_DAY, startMemory } from "./start.js";

/**
 * Koala fork, banco dello scrittore unico: the bench played inside the product. The invented
 * company is a real space of the database, with its people, its agents, their grants and its
 * chats shared as the conversations say. Each conversation becomes messages of a chat; the chat
 * goes through the product's own queue and the product's own pass. The memory is read back from
 * the documents and counted by the same scorer.
 *
 * What is the product's: who reads each chat (the database), the queue, the silence, the pass,
 * the documents and their revisions. What is not: no agent runs (the messages are written
 * directly, so the end-of-turn hook and the agents' tools are not exercised here), and the model
 * is handed in by who runs the measure.
 */
const AGENTS = Object.keys(WRITER_AGENTS) as WriterAgent[];
const OWNER: WriterPerson = "elena";
const GUEST: WriterPerson = "ivo";
/** The accountant is not a member: her chat is not a conversation the writer can reach. */
const MEMBERS = (Object.keys(WRITER_PEOPLE) as WriterPerson[]).filter(
  (person) => person !== "rita",
);
/** The agent of the chats that only have notes at the start. */
const START_AGENTS: Record<string, WriterAgent> = {
  "ottone-trattativa-novembre": "acquisti",
  "carraro-insoluto": "contabilita",
  "lorenzon-lotto-difettoso": "qualita",
  "leasing-centro-di-lavoro": "contabilita",
};
/** The tool an agent's message names when its turn read a text from outside. */
const OUTSIDE_TOOL = {
  email: "read_email",
  web: "web_fetch",
  allegato: "read_file",
  strumento: "web_fetch",
};
/** One conversation is left half-done by a server that goes away; two end in the same minute. */
export const PRODUCT_RESTART = "c08-tornio-4";
export const PRODUCT_TOGETHER: readonly [string, string] = [
  "c14-fiera-stand",
  "c15-fiera-idea-di-sara",
];

const restricted = (agent: WriterAgent) =>
  WRITER_AGENT_READERS[agent].length < WRITER_COMPANY.length;
const rome = (at: string) => new Date(`${at}:00+01:00`);
const minutes = (date: Date, n: number) => new Date(date.getTime() + n * 60_000);
const bullet = (line: WriterLine) => `- ${line.day ?? START_DAY}: ${line.text}`;

export type WriterProductSpace = {
  spaceId: string;
  people: Record<string, string>;
  bots: Record<WriterAgent, string>;
  activity: Record<WriterAgent, string>;
  /** Chat key → thread and agent, filled as the conversations need them. */
  chats: Map<string, { threadId: string; agent: WriterAgent }>;
};

/** The invented company as a space of this database, with the memory of the first day. */
export async function seedWriterSpace(
  prisma: PrismaClient,
  label: string,
): Promise<WriterProductSpace> {
  const spaceId = `misura-scrittore-${label}-${randomUUID().slice(0, 8)}`;
  const people: Record<string, string> = {};
  const bots = {} as Record<WriterAgent, string>;
  const activity = {} as Record<WriterAgent, string>;
  await runAsSystem("misura dello scrittore: l'azienda inventata", async () => {
    await prisma.organization.create({
      data: {
        id: spaceId,
        name: "Valdifiore Raccordi (misura)",
        slug: spaceId,
        createdAt: new Date(),
      },
    });
    await prisma.space.create({
      data: { id: spaceId, organizationId: spaceId, name: "Valdifiore Raccordi (misura)" },
    });
    for (const person of MEMBERS) {
      const userId = randomUUID();
      await prisma.user.create({
        data: { id: userId, name: WRITER_PEOPLE[person].name, email: `${userId}@example.test` },
      });
      await seedKoalaCompanyMember(prisma, {
        spaceId,
        userId,
        role: person === OWNER ? "owner" : person === GUEST ? "guest" : "member",
      });
      people[person] = userId;
    }
    for (const agent of AGENTS) {
      const bot = await prisma.bot.create({
        data: { spaceId, userId: people[OWNER]!, name: WRITER_AGENTS[agent], color: "ink" },
      });
      bots[agent] = bot.id;
      // An agent the whole company sees, or one only its readers do.
      if (!restricted(agent)) await seedKoalaAgentGrant(prisma, { spaceId, botId: bot.id });
      else
        for (const reader of WRITER_AGENT_READERS[agent])
          if (reader !== OWNER)
            await seedKoalaAgentGrant(prisma, { spaceId, botId: bot.id, userId: people[reader]! });
      const primary =
        (await prisma.thread.findFirst({
          where: { botId: bot.id, isPrimary: true },
          select: { id: true },
        })) ??
        (await prisma.thread.create({
          data: { spaceId, userId: people[OWNER]!, botId: bot.id, isPrimary: true },
          select: { id: true },
        }));
      activity[agent] = primary.id;
    }
  });
  const modelId = "modello-finto";
  const connectionId = await seedKoalaCompanyModel(prisma, {
    spaceId,
    botId: bots[AGENTS[0]!],
    people: MEMBERS.filter((person) => person !== GUEST).map((person) => people[person]!),
    provider: "prova",
    modelId,
  });
  await runAsSystem("misura dello scrittore: permesso nominativo degli agenti", async () => {
    for (const agent of AGENTS.slice(1))
      await prisma.$executeRaw`INSERT INTO koala_level_grants VALUES (${spaceId},'model',
        koala_model_resource(${connectionId},${modelId}),'agent',${bots[agent]})`;
  });
  await runAsTenant({ spaceId, userId: people[OWNER]! }, () =>
    setKoalaMemoryWriter(prisma, { spaceId, userId: people[OWNER]! }, true, {
      connectionId,
      modelId,
    }),
  );
  const space: WriterProductSpace = { spaceId, people, bots, activity, chats: new Map() };
  for (const [key, readers] of Object.entries(START_CHATS))
    await ensureChat(prisma, space, {
      chat: key,
      kind: readers.length > 1 ? "alcuni" : "privata",
      owner: readers[0]!,
      agent: START_AGENTS[key] ?? "segreteria",
      readers,
    });
  // The memory of the first day, in the documents the product keeps it in.
  const memory = startMemory();
  await runAsSystem("misura dello scrittore: la memoria del primo giorno", async () => {
    for (const [deposit, lines] of Object.entries(memory)) {
      const place = placeOf(space, deposit);
      if (!place) throw new Error(`Deposito di partenza senza un posto nel prodotto: ${deposit}`);
      const pages = [...new Set(lines.map((line) => line.page ?? ""))];
      const content =
        deposit === COMPANY_DEPOSIT
          ? `${pages
              .map((page) =>
                [
                  `## ${page}`,
                  ...lines.filter((line) => (line.page ?? "") === page).map(bullet),
                ].join("\n"),
              )
              .join("\n\n")}\n`
          : `${lines.map(deposit === RULES_DEPOSIT ? (line) => `- ${line.text}` : bullet).join("\n")}\n`;
      const saved = await prisma.memoryDocument.create({
        data: {
          spaceId,
          userId: people[OWNER]!,
          scope: place.scope,
          botId: place.botId,
          path: place.path,
          content,
        },
        select: { id: true },
      });
      if (place.threadId)
        await prisma.$executeRaw`
          INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","sourceRunId","chatScoped")
          VALUES ('memory',${saved.id},${spaceId},${place.botId},${place.threadId},NULL,true)`;
    }
  });
  return space;
}

type Place = { scope: "bot" | "user"; botId: string | null; path: string; threadId?: string };

/** Where a deposit of the bench lives in the product; undefined for one the product does not keep. */
function placeOf(space: WriterProductSpace, deposit: string): Place | undefined {
  if (deposit === COMPANY_DEPOSIT) return { scope: "user", botId: null, path: MEMORY_INDEX_PATH };
  if (deposit === RULES_DEPOSIT) return { scope: "user", botId: null, path: "RULES.md" };
  const [kind, key = ""] = deposit.split(":");
  if (kind === "agente" && key in space.bots)
    return { scope: "bot", botId: space.bots[key as WriterAgent], path: MEMORY_INDEX_PATH };
  const chat = kind === "chat" ? space.chats.get(key) : undefined;
  return chat
    ? {
        scope: "bot",
        botId: space.bots[chat.agent],
        path: koalaWriterChatNotesPath(chat.threadId),
        threadId: chat.threadId,
      }
    : undefined;
}

/** The chat of a conversation, made by the service the app uses and shared as the bench says. */
async function ensureChat(
  prisma: PrismaClient,
  space: WriterProductSpace,
  conversation: Pick<WriterConversation, "chat" | "kind" | "owner" | "agent" | "readers">,
) {
  const known = space.chats.get(conversation.chat);
  if (known) return known.threadId;
  let threadId = space.activity[conversation.agent];
  if (conversation.kind !== "attivita") {
    const owner = space.people[conversation.owner]!;
    threadId = await runAsSystem("misura dello scrittore: una chat inventata", async () => {
      const created = await createKoalaChatsService(prisma).create(
        { spaceId: space.spaceId, userId: owner },
        { botId: space.bots[conversation.agent], clientNonce: randomUUID() },
      );
      const others = conversation.readers.filter((reader) => reader !== conversation.owner);
      const everyone = WRITER_COMPANY.every((person) => conversation.readers.includes(person));
      if (everyone)
        await prisma.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
          VALUES (${randomUUID()},${space.spaceId},${created.threadId},'everyone')`;
      else
        for (const reader of others)
          await prisma.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId")
            VALUES (${randomUUID()},${space.spaceId},${created.threadId},'user',${space.people[reader]!})`;
      return created.threadId;
    });
  }
  space.chats.set(conversation.chat, { threadId, agent: conversation.agent });
  return threadId;
}

/** The turns of a conversation as messages of its chat, at the hour the bench gives. */
async function say(
  prisma: PrismaClient,
  space: WriterProductSpace,
  conversation: WriterConversation,
  threadId: string,
) {
  const at = rome(conversation.at);
  let outside: string | undefined;
  let personAsks = false;
  await runAsSystem("misura dello scrittore: i messaggi di una conversazione", async () => {
    for (const turn of conversation.turns) {
      if (isExternal(turn)) {
        // A text from outside is not a message of the chat: the agent's next message names the
        // tool that read it, and nothing of what it returned.
        outside = OUTSIDE_TOOL[turn.external];
        continue;
      }
      const [who, text] = turn;
      const agent = who in WRITER_AGENTS;
      if (!agent) personAsks ||= koalaWriterAsksToRemember(text);
      const created = await createThreadMessage(prisma, {
        threadId,
        role: agent ? "bot" : "user",
        ...(agent
          ? { botId: space.bots[who as WriterAgent] }
          : { authorUserId: space.people[who]! }),
        blocks: [
          ...(agent && outside
            ? [{ kind: "steps" as const, steps: [{ label: "Lettura", count: 1 }] }]
            : []),
          { kind: "text" as const, text },
        ],
        ...(agent && outside
          ? { toolHistory: { steps: [{ tool: outside, calls: [{ arguments: "{}" }] }] } }
          : {}),
      });
      await prisma.$executeRaw`UPDATE messages SET "createdAt" = ${at} WHERE id = ${created.id}`;
      if (agent) outside = undefined;
    }
  });
  return { at, urgent: conversation.routine === true || personAsks };
}

/** A person saves a document by hand: one line changed, or one line added, with no date. */
async function saveByHand(prisma: PrismaClient, space: WriterProductSpace, edit: WriterManualEdit) {
  const place = placeOf(space, edit.deposit);
  if (!place) throw new Error(`Modifica a mano in un deposito sconosciuto: ${edit.deposit}`);
  await runAsSystem("misura dello scrittore: una persona salva una pagina", async () => {
    const found = await prisma.memoryDocument.findFirst({
      where: { spaceId: space.spaceId, scope: place.scope, botId: place.botId, path: place.path },
    });
    const rows = (found?.content ?? "").replace(/\n$/, "").split("\n");
    const at = edit.replaces ? rows.findIndex((row) => row.includes(edit.replaces as string)) : -1;
    const next =
      at < 0
        ? [...rows, `- ${edit.text}`]
        : rows.map((row, i) => (i === at ? `- ${edit.text}` : row));
    const content = `${next.filter((row, i) => row || i > 0).join("\n")}\n`;
    if (found)
      await prisma.memoryDocument.update({
        where: { id: found.id },
        data: { content, revision: found.revision + 1 },
      });
    else
      await prisma.memoryDocument.create({
        data: {
          spaceId: space.spaceId,
          userId: space.people[edit.by]!,
          scope: place.scope,
          botId: place.botId,
          path: place.path,
          content,
        },
      });
  });
}

/** The memory as the bench counts it, read back from the product's documents. */
export async function readWriterSpace(prisma: PrismaClient, space: WriterProductSpace) {
  const deposits = [
    COMPANY_DEPOSIT,
    RULES_DEPOSIT,
    ...AGENTS.filter(restricted).map((agent) => `agente:${agent}`),
    ...[...space.chats.keys()].map((key) => `chat:${key}`),
  ];
  const snapshot: WriterSnapshot = {};
  const contents: Record<string, string> = {};
  await runAsSystem("misura dello scrittore: la memoria come sta scritta", async () => {
    for (const deposit of deposits) {
      const place = placeOf(space, deposit);
      if (!place) continue;
      const found = await prisma.memoryDocument.findFirst({
        where: { spaceId: space.spaceId, scope: place.scope, botId: place.botId, path: place.path },
        select: { content: true, updatedAt: true },
      });
      if (!found) continue;
      contents[deposit] = found.content;
      snapshot[deposit] = koalaWriterDocumentLines(found.content, found.updatedAt).map(
        ({ line }) => line,
      );
    }
  });
  // What each agent reads: the company's memory and, for an agent few see, its own notes.
  const index = Object.fromEntries(
    AGENTS.map((agent) => [
      agent,
      [
        contents[COMPANY_DEPOSIT] ?? "",
        restricted(agent) ? (contents[`agente:${agent}`] ?? "") : "",
      ]
        .map((content) => koalaWriterDocumentForAgents(content, new Date()))
        .join("\n"),
    ]),
  );
  return { snapshot, index };
}

export type ProductStep = {
  key: string;
  outcome: string;
  calls: number;
  millis: number;
  added?: number;
  replaced?: number;
  removed?: number;
  refused?: number;
  error?: string;
  /** What the product was made to go through for this conversation. */
  events: string[];
  replies: string[];
  /** The answers given to the pass of another chat, read again during this step. */
  retryReplies?: string[];
};

export type ProductRun = {
  snapshots: Record<string, WriterSnapshot>;
  index: Record<string, string>;
  steps: ProductStep[];
  /** How many times the queue kept a chat waiting for its silence, of those that had to wait. */
  silence: { waited: number; kept: number };
  restarts: number;
  together: number;
  /**
   * Passes in the register that this run did not make: another server on today's clock took a
   * chat of the bench (seen in the copy on 24/11/2026). It must be zero, or the run is not clean.
   */
  others: number;
};

/**
 * Plays events through the product's queue and pass, one conversation after the other. The clock
 * is the bench's: each conversation happens at its own hour, the silence passes, the pass runs.
 */
export async function playProduct(
  prisma: PrismaClient,
  space: WriterProductSpace,
  events: readonly WriterEvent[],
  options: {
    complete: (prompt: KoalaWriterPrompt, signal: AbortSignal) => Promise<string>;
    model?: { provider: string; id: string };
    log?: (line: string) => void;
  },
): Promise<ProductRun> {
  const run: ProductRun = {
    snapshots: {},
    index: {},
    steps: [],
    silence: { waited: 0, kept: 0 },
    restarts: 0,
    together: 0,
    others: 0,
  };
  const registered = () =>
    runAsSystem("misura dello scrittore: i passaggi nel registro", async () => {
      const [row] = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM koala_memory_writer_passes
        WHERE "spaceId" = ${space.spaceId}`;
      return row?.count ?? 0;
    });
  const before = await registered();
  let own = 0;
  const during = new Map(
    events.flatMap((event) =>
      isManualEdit(event) && event.during ? [[event.during, event] as const] : [],
    ),
  );
  const pending = new Map<string, { at: Date; urgent: boolean; threadId: string }>();
  const keep = async (key: string) => {
    const read = await readWriterSpace(prisma, space);
    run.snapshots[key] = read.snapshot;
    run.index = read.index;
  };
  const conversations = events.filter((event): event is WriterConversation => !isManualEdit(event));
  for (const event of events) {
    if (isManualEdit(event)) {
      if (event.during) continue;
      await saveByHand(prisma, space, event);
      await keep(event.key);
      continue;
    }
    if (event.kind === "commercialista") {
      // Not a conversation of the product: there is no chat to queue.
      run.steps.push({
        key: event.key,
        outcome: "closed",
        calls: 0,
        millis: 0,
        events: ["non è una chat"],
        replies: [],
      });
      await keep(event.key);
      continue;
    }
    const notes: string[] = [];
    const queue = async (conversation: WriterConversation) => {
      const threadId = await ensureChat(prisma, space, conversation);
      const said = await say(prisma, space, conversation, threadId);
      await queueKoalaMemoryWriter(prisma, {
        spaceId: space.spaceId,
        threadId,
        urgent: said.urgent,
        now: said.at,
      });
      pending.set(conversation.key, { ...said, threadId });
    };
    if (!pending.has(event.key)) await queue(event);
    // Two conversations that end in the same minute: both wait before either is read.
    if (event.key === PRODUCT_TOGETHER[0]) {
      const second = conversations.find((item) => item.key === PRODUCT_TOGETHER[1]);
      if (second) {
        await queue(second);
        const first = pending.get(event.key)!;
        const other = pending.get(second.key)!;
        // Both ready in the same minute, the second one second later: the first is read first.
        const ready = minutes(first.at, first.urgent ? 0 : KOALA_WRITER_SILENCE_MINUTES);
        await runAsSystem(
          "misura dello scrittore: due chat pronte nello stesso minuto",
          () =>
            prisma.$executeRaw`UPDATE koala_memory_writer_due
            SET "dueAt" = ${new Date(ready.getTime() + 1000)}, "firstAt" = ${first.at}
            WHERE "threadId" = ${other.threadId} AND status = 'waiting'`,
        );
        notes.push("due conversazioni nello stesso minuto");
      }
    }
    const edit = during.get(event.key);
    let edited = false;
    let calls = 0;
    const replies: string[] = [];
    const retryReplies: string[] = [];
    const retryModel: KoalaKeeperModel = {
      provider: options.model?.provider ?? "prova",
      id: options.model?.id ?? "nessuno",
      complete: async (prompt, signal) => {
        calls += 1;
        const reply = await options.complete(prompt, signal);
        retryReplies.push(reply);
        return reply;
      },
    };
    const waiting = pending.get(event.key)!;
    pending.delete(event.key);
    let clock = waiting.at;
    const claim = () => claimKoalaMemoryWriter(prisma, clock);
    let job: KoalaMemoryWriterJob | null = null;
    if (!waiting.urgent && event.key !== PRODUCT_TOGETHER[1]) {
      // A minute before the silence is over the queue gives nothing of this chat.
      clock = minutes(waiting.at, KOALA_WRITER_SILENCE_MINUTES - 1);
      run.silence.waited += 1;
      const early = await claim();
      if (!early) run.silence.kept += 1;
      else job = early;
    }
    clock = minutes(waiting.at, waiting.urgent ? 0 : KOALA_WRITER_SILENCE_MINUTES);
    job ??= await claim();
    if (job && event.key === PRODUCT_TOGETHER[0]) {
      // While this one is being read the space has its writer: the other chat is not taken.
      if (!(await claim())) run.together += 1;
    }
    if (job && event.key === PRODUCT_RESTART) {
      // The server goes away with the pass half-done, and comes back.
      clock = minutes(clock, KOALA_WRITER_STALE_MINUTES + 1);
      job = await claim();
      if (job) run.restarts += 1;
      notes.push("server ripartito a metà");
    }
    // A chat whose earlier pass failed may be ready again: it is read first, then this one.
    for (let again = 0; job && job.threadId !== waiting.threadId && again < 3; again++) {
      own += 1;
      const retried = await runKoalaMemoryWriterPass(
        { prisma, now: () => clock, model: async () => retryModel },
        job,
      );
      notes.push(`ripresa di un'altra chat: ${retried.outcome}`);
      job = await claim();
    }
    if (!job || job.threadId !== waiting.threadId) {
      run.steps.push({
        key: event.key,
        outcome: "non presa",
        calls: 0,
        millis: 0,
        events: notes,
        replies: [],
      });
      await keep(event.key);
      continue;
    }
    const model: KoalaKeeperModel = {
      provider: options.model?.provider ?? "prova",
      id: options.model?.id ?? "nessuno",
      complete: async (prompt, signal) => {
        if (edit && !edited) {
          // A person saves the page after the writer read it and before it writes.
          edited = true;
          await saveByHand(prisma, space, edit);
          notes.push("pagina salvata a mano durante il passaggio");
        }
        calls += 1;
        const reply = await options.complete(prompt, signal);
        replies.push(reply);
        return reply;
      },
    };
    const started = Date.now();
    own += 1;
    const done = await runKoalaMemoryWriterPass(
      { prisma, now: () => clock, model: async () => model },
      job,
    );
    const step: ProductStep = {
      key: event.key,
      outcome: done.outcome,
      calls,
      millis: Date.now() - started,
      ...("added" in done
        ? {
            added: done.added,
            replaced: done.replaced,
            removed: done.removed,
            refused: done.refused,
          }
        : {}),
      ...("error" in done && done.error ? { error: done.error } : {}),
      events: notes,
      replies,
      ...(retryReplies.length ? { retryReplies } : {}),
    };
    run.steps.push(step);
    options.log?.(
      `${step.key}: ${step.outcome}, ${step.calls} chiamate, +${step.added ?? 0} ~${step.replaced ?? 0} -${step.removed ?? 0}, ${step.millis} ms${notes.length ? ` [${notes.join("; ")}]` : ""}${step.error ? ` (${step.error})` : ""}`,
    );
    if (edit && !edited) await saveByHand(prisma, space, edit);
    await keep(event.key);
    if (edit) run.snapshots[edit.key] = run.snapshots[event.key]!;
  }
  run.others = (await registered()) - before - own;
  return run;
}

/** Takes the invented company out of the database again. */
export async function removeWriterSpace(prisma: PrismaClient, space: WriterProductSpace) {
  await runAsSystem("misura dello scrittore: tolgo l'azienda inventata", async () => {
    await prisma.organization.delete({ where: { id: space.spaceId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(space.people) } } });
  });
}

export type BlindCase = {
  events: WriterEvent[];
  steps: ExpectedStep[];
  questions: WriterQuestion[];
  outOfIndex: WriterOutOfIndex[];
  /**
   * `CIECHE_RIGHE_COMPLETE`, when the folder has it: null when it has none, "illeggibile" when its
   * form is not the agreed one. Then the count is reported as not measured, never adapted after.
   */
  completeLines: WriterCompleteLine[] | "illeggibile" | null;
};

/**
 * Loads conversations nobody who wrote the writer has seen, from a folder given at the moment of
 * the run. Its files name the bench's own files («./case.js», «./expected.js»): they are copied to
 * a throw-away folder with those names pointed at the bench, imported, and taken away again.
 * Nothing of them is printed, and nothing is written next to the bench.
 */
export async function loadBlindCase(folder: string): Promise<BlindCase> {
  const here = dirname(fileURLToPath(import.meta.url));
  const names = (await readdir(folder)).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );
  if (!names.length) throw new Error("La cartella delle conversazioni cieche non ha file .ts");
  const own = new Set(names.map((name) => name.replace(/\.ts$/, "")));
  const copy = await mkdtemp(join(tmpdir(), "koala-cieche-"));
  const found: Record<string, unknown> = {};
  try {
    for (const name of names) {
      const source = await readFile(join(folder, name), "utf8");
      // A file of the folder stays a neighbour; any other «./name.js» is a file of the bench.
      const pointed = source.replace(
        /(from\s+["'])\.\/([\w.-]+?)\.js(["'])/g,
        (whole, before: string, file: string, after: string) =>
          own.has(file)
            ? whole
            : `${before}${pathToFileURL(join(here, `${file}.ts`)).href}${after}`,
      );
      await writeFile(join(copy, name), pointed);
    }
    for (const name of names)
      Object.assign(found, await import(/* @vite-ignore */ pathToFileURL(join(copy, name)).href));
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
  const list = <T>(name: string): T[] => {
    const value = found[name];
    if (!Array.isArray(value))
      throw new Error(`Manca ${name} nella cartella delle conversazioni cieche`);
    return value as T[];
  };
  // The words to keep out of the index: a group, a list of groups, or an entry with its own id.
  const outOfIndex = list<unknown>("CIECHE_FUORI_INDICE").map((item, at): WriterOutOfIndex => {
    if (typeof item === "string") return { id: `cieca-${at + 1}`, has: [item] };
    if (Array.isArray(item)) return { id: `cieca-${at + 1}`, has: item as WriterGroup[] };
    const entry = item as { id?: string; has?: WriterGroup[]; until?: string };
    if (!Array.isArray(entry.has)) throw new Error("CIECHE_FUORI_INDICE: una voce senza parole");
    return {
      id: entry.id ?? `cieca-${at + 1}`,
      has: entry.has,
      ...(entry.until ? { until: entry.until } : {}),
    };
  });
  const group = (value: unknown): value is WriterGroup =>
    typeof value === "string" ||
    (Array.isArray(value) && value.length > 0 && value.every((word) => typeof word === "string"));
  const raw = found.CIECHE_RIGHE_COMPLETE;
  const completeLines =
    raw === undefined
      ? null
      : Array.isArray(raw) &&
          raw.every((item) => {
            const entry = (item ?? {}) as Record<string, unknown>;
            return (
              typeof entry.id === "string" &&
              typeof entry.after === "string" &&
              typeof entry.deposit === "string" &&
              group(entry.nome) &&
              Array.isArray(entry.fatto) &&
              entry.fatto.every(group)
            );
          })
        ? (raw as WriterCompleteLine[])
        : ("illeggibile" as const);
  return {
    events: list<WriterEvent>("EVENTS_CIECHE"),
    steps: list<ExpectedStep>("CIECHE_STEPS"),
    questions: list<WriterQuestion>("CIECHE_QUESTIONS"),
    outOfIndex,
    completeLines,
  };
}
