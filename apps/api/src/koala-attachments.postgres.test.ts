import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentRunRequest, JobPublisher } from "@rakazo/adapter-kit";
import {
  createRunExecutor,
  EncryptedSecretStore,
  FakeBrowserProvider,
  KOALA_PDF_READING_PURPOSE,
  koalaGateway,
  LocalAgentHomeStore,
  LocalArtifactStore,
  NoneSandboxProvider,
  ScriptedAgentRuntime,
} from "@rakazo/adapters";
import type { KoalaDataLevel, MessageBlock } from "@rakazo/contracts";
import { messageBlockForArtifact, promptTextForAttachments } from "@rakazo/core";
import { inventedDocx, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  bindKoalaPracticeWork,
  createDb,
  createKoalaChatsService,
  createKoalaPractice,
  createThreadEvents,
  createThreadMessage,
  koalaRunDataLevel,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createOwnedArtifact } from "./content/artifacts.js";

/**
 * Koala fork, 20/11/2026, on PostgreSQL with the restricted login: an agent with no computer
 * (SANDBOX_PROVIDER=none) reads the PDF and the Word document attached in its chat with
 * read_attachment, answers, and its run is completed. The file's level is the level of the call
 * that carries it, in the gateway's log. A file of another chat or another space is never read,
 * and a practice's chat keeps its file where it is. Invented company, people and documents.
 */
const LOCAL = "http://127.0.0.1:9/v1";
const REPLY = "Ho letto il bilancio inventato: utile netto 21.500 euro.";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("chat attachments without a computer", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let system: PrismaClient;
  let dataDir: string;
  let artifacts: LocalArtifactStore;
  let company: KoalaPracticeCompany;
  let other: KoalaPracticeCompany;
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
  };

  const owner = (of: KoalaPracticeCompany = company) => koalaPracticeActor(of, "owner");
  const upload = (
    name: string,
    mimeType: string,
    bytes: Uint8Array,
    threadId: string,
    level: KoalaDataLevel,
    of: KoalaPracticeCompany = company,
  ) =>
    runAsTenant(owner(of), () =>
      createOwnedArtifact({ prisma, artifacts }, owner(of), {
        botId: of.botId,
        threadId,
        name,
        mimeType,
        contentBase64: Buffer.from(bytes).toString("base64"),
        clientNonce: randomUUID(),
        level,
      }),
    );
  /** A new personal chat of the owner with the agent, as the product opens it. */
  const newChat = async (of: KoalaPracticeCompany = company) => {
    const { threadId } = await createKoalaChatsService(prisma).create(
      { spaceId: of.spaceId, userId: of.people.owner },
      { botId: of.botId, clientNonce: randomUUID() },
    );
    return threadId;
  };

  /** The owner writes in the chat with the files attached; a run of the agent answers it. */
  async function ask(
    threadId: string,
    text: string,
    files: Array<{ id: string; name: string; mimeType: string; size: number }>,
  ) {
    const blocks: MessageBlock[] = [
      { kind: "text", text },
      ...files.map((file) => messageBlockForArtifact(file)),
    ];
    const message = await runAsSystem("test fixture: the owner's message", () =>
      createThreadMessage(prisma, {
        threadId,
        role: "user",
        blocks,
        authorUserId: company.people.owner,
      }),
    );
    const task = await system.task.create({
      data: {
        spaceId: company.spaceId,
        userId: company.people.owner,
        botId: company.botId,
        threadId,
        prompt: promptTextForAttachments(text, files),
        status: "running",
      },
    });
    return system.run.create({
      data: {
        spaceId: company.spaceId,
        userId: company.people.owner,
        botId: company.botId,
        threadId,
        taskId: task.id,
        status: "queued",
        trigger: "user",
        sourceMessageId: message.id,
      },
    });
  }

  /** The fake model calls read_attachment with each argument set, then answers. */
  async function runAgent(runId: string, calls: Array<Record<string, unknown>>) {
    const requests: AgentRunRequest[] = [];
    const results: unknown[] = [];
    const runtime = {
      describe: () => ({
        ...new ScriptedAgentRuntime().describe(),
        capabilities: { streaming: true, compaction: false, tools: true, scripted: false },
      }),
      abort: async () => undefined,
      async *run(request: AgentRunRequest) {
        requests.push(request);
        for (const [index, { tool = "read_attachment", ...args }] of calls.entries())
          results.push(await request.executeTool!(String(tool), args, `leggi-${index}`));
        yield { type: "text" as const, text: REPLY };
        yield { type: "done" as const, text: REPLY };
      },
    };
    const jobs: JobPublisher = {
      enqueue: vi.fn(async () => undefined),
      enqueueIn: vi.fn(async () => undefined),
      enqueueManyIn: vi.fn(async () => undefined),
      cancelIn: vi.fn(async () => undefined),
      cancel: vi.fn(async () => undefined),
      close: async () => undefined,
    };
    const executor = createRunExecutor({
      prisma,
      events: createThreadEvents(prisma),
      jobs,
      sandbox: new NoneSandboxProvider(),
      browser: new FakeBrowserProvider(),
      runtime,
      home: new LocalAgentHomeStore(dataDir),
      memory: new MarkdownMemoryStore(prisma),
      memoryProviders: { resolve: async () => null },
      secretStore: new EncryptedSecretStore("fake-fixture-encryption-key"),
      secrets: [],
      artifacts,
      deploymentModelKey: "fake-fixture-model-key",
      deploymentModelConfigured: true,
      dataDir,
    });
    await runAsTenant(owner(), () => executor.continueRun(runId, "allegati-worker"));
    return { requests, results };
  }

  const text = (result: unknown) =>
    ((result as { content?: Array<{ type: string; text?: string }> }).content ?? [])
      .map((part) => part.text ?? `[${part.type}]`)
      .join("\n");

  /** A call of the run, through Koala Gateway to an invented local model; the log's level. */
  async function loggedLevel(runId: string) {
    const purpose = `${KOALA_PDF_READING_PURPOSE} ${randomUUID()}`;
    await runAsTenant(owner(), () =>
      koalaGateway(prisma).call(
        {
          userId: company.people.owner,
          spaceId: company.spaceId,
          botId: company.botId,
          provider: "local",
          model: "koala-finto",
          method: "api-key",
          endpoint: LOCAL,
          purpose,
          levelRunId: runId,
        },
        async () => "risposta inventata",
      ),
    );
    const [row] = await runAsSystem(
      "test read: the gateway's log",
      () =>
        prisma.$queryRaw<Array<{ dataClass: string; outcome: string }>>`
        SELECT "dataClass", outcome FROM koala_model_decisions WHERE purpose = ${purpose}`,
    );
    return row;
  }

  const counts = (spaceId: string) =>
    runAsSystem("test read: files and their chats", async () => {
      const [row] = await prisma.$queryRaw<
        Array<{ files: number; bindings: number; sources: number }>
      >`
        SELECT (SELECT count(*)::int FROM artifacts WHERE "spaceId" = ${spaceId}) AS files,
          (SELECT count(*)::int FROM koala_chats_artifacts c JOIN artifacts a ON a.id = c."artifactId"
            WHERE a."spaceId" = ${spaceId}) AS bindings,
          (SELECT count(*)::int FROM koala_source_versions WHERE "spaceId" = ${spaceId}) AS sources`;
      return row!;
    });

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = "koala-finto";
    process.env.RAKAZO_LOCAL_MODELS_URL = LOCAL;
    db = createDb(process.env.DATABASE_URL!);
    prisma = db.prisma;
    system = asSystem(prisma);
    dataDir = await mkdtemp(join(tmpdir(), "koala-allegati-"));
    artifacts = new LocalArtifactStore(dataDir);
    await system.deploymentSettings.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        defaultModelProvider: "openrouter",
        defaultModelId: "openai/gpt-4o",
      },
      update: { defaultModelProvider: "openrouter", defaultModelId: "openai/gpt-4o" },
    });
    company = await seedKoalaPracticeCompany(prisma, "allegati");
    other = await seedKoalaPracticeCompany(prisma, "allegati-altra");
    // SANDBOX_PROVIDER=none: the agent's computer can never start.
    const bot = await system.bot.findUniqueOrThrow({ where: { id: company.botId } });
    if (bot.computerId)
      await system.computer.update({ where: { id: bot.computerId }, data: { kind: "none" } });
    else {
      const computer = await system.computer.create({
        data: {
          spaceId: company.spaceId,
          userId: company.people.owner,
          scopeKey: company.botId,
          homeKey: company.botId,
          kind: "none",
          state: "stopped",
        },
      });
      await system.bot.update({ where: { id: bot.id }, data: { computerId: computer.id } });
    }
  });

  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    if (saved.models === undefined) delete process.env.RAKAZO_LOCAL_MODELS;
    if (saved.url === undefined) delete process.env.RAKAZO_LOCAL_MODELS_URL;
    if (prisma) {
      await prisma.$disconnect();
      await db.pool.end();
    }
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("reads a three-page PDF and a Word file attached in a practice's chat, answers, and completes", async () => {
    const chat = await newChat();
    const practice = await runAsTenant(owner(), () =>
      createKoalaPractice(prisma, owner(), {
        clientName: "Rossi Inventata srl",
        title: "Bilancio inventato 2026",
      }),
    );
    await runAsTenant(owner(), () =>
      bindKoalaPracticeWork(prisma, owner(), { practiceId: practice.id, threadId: chat }),
    );
    const pdf = await upload(
      "bilancio-2026.pdf",
      "application/pdf",
      inventedPdf([
        ["Bilancio inventato 2026 della Rossi Inventata srl.", "Ricavi: 120.000 euro."],
        ["Costi del personale: 45.000 euro.", "Ammortamenti: 8.000 euro."],
        ["Utile netto: 21.500 euro.", "Firmato: Mario Inventato."],
      ]),
      chat,
      "riservato",
    );
    const docx = await upload(
      "lettera.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      inventedDocx(["Gentile cliente inventato,", "il bilancio è pronto per la firma."]),
      chat,
      "privato",
    );
    const before = await counts(company.spaceId);
    const run = await ask(chat, "Analizza il bilancio e la lettera allegati.", [pdf, docx]);

    const { requests, results } = await runAgent(run.id, [
      { file: "bilancio-2026.pdf" },
      { file: "lettera.docx" },
      { tool: "search_attachment", file: "bilancio-2026.pdf", query: "utile netto" },
    ]);

    expect(await system.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
      status: "completed",
      error: null,
    });
    // No computer: its tools are not offered, the reading tool is, and the prompt says so.
    const offered = requests[0]!.tools.map((tool) => tool.name);
    expect(offered).toEqual(expect.arrayContaining(["read_attachment", "search_attachment"]));
    for (const tool of ["read_file", "shell", "list_files"]) expect(offered).not.toContain(tool);
    expect(requests[0]!.prompt).toContain("Read any other attachment with read_attachment");
    expect(requests[0]!.prompt).toContain('"bilancio-2026.pdf"');
    expect(requests[0]!.prompt).not.toContain("/attachments/");
    // The agent received the content: every page of the PDF, the Word paragraphs.
    const pdfText = text(results[0]);
    expect(pdfText).toContain('Attachment "bilancio-2026.pdf" (PDF, 3 pages)');
    for (const words of [
      "Ricavi: 120.000 euro.",
      "Ammortamenti: 8.000 euro.",
      "Utile netto: 21.500 euro.",
    ])
      expect(pdfText).toContain(words);
    expect(text(results[1])).toContain("il bilancio è pronto per la firma.");
    expect(text(results[2])).toContain("[pagina 3, passaggio 1] Utile netto: 21.500 euro.");
    // The answer is in the chat.
    const answer = await system.message.findFirst({
      where: { threadId: chat, role: "bot", runId: run.id },
      orderBy: { seq: "desc" },
    });
    expect(JSON.stringify(answer?.blocks)).toContain("utile netto 21.500 euro");
    // The file's level is the run's, and it is in the gateway's log of the call that carries it.
    const [raised] = await runAsSystem(
      "test read: the level the run reached",
      () =>
        prisma.$queryRaw<
          Array<{ level: string }>
        >`SELECT level FROM koala_run_levels WHERE "runId" = ${run.id}`,
    );
    expect(raised?.level).toBe("riservato");
    expect(await koalaRunDataLevel(prisma, run.id)).toBe("riservato");
    expect(await loggedLevel(run.id)).toEqual({ dataClass: "riservato", outcome: "completed" });
    // Reading moved nothing: the files stay in the practice's chat, nothing was copied or added.
    expect(await counts(company.spaceId)).toEqual(before);
    const [work] = await runAsSystem(
      "test read: the run works for the practice",
      () =>
        prisma.$queryRaw<
          Array<{ practiceId: string }>
        >`SELECT p AS "practiceId" FROM koala_run_practices(${run.id}) p`,
    );
    expect(work?.practiceId).toBe(practice.id);
  });

  it("never reads a file of another chat or another space, and the level stays Privato", async () => {
    const secretChat = await newChat();
    const secret = await upload(
      "segreto-altra-chat.pdf",
      "application/pdf",
      inventedPdf([["Dato riservato inventato di un'altra chat."]]),
      secretChat,
      "riservato",
    );
    const otherChat = await newChat(other);
    const foreign = await upload(
      "segreto-altro-spazio.pdf",
      "application/pdf",
      inventedPdf([["Dato inventato di un'altra azienda."]]),
      otherChat,
      "riservato",
      other,
    );
    const chat = await newChat();
    const note = await upload(
      "nota.txt",
      "text/plain",
      new TextEncoder().encode("Nota inventata della chat."),
      chat,
      "pubblico",
    );
    const run = await ask(chat, "Leggi la nota.", [note]);

    const { results } = await runAgent(run.id, [
      { file: "segreto-altra-chat.pdf" },
      { file: secret.id },
      { file: foreign.id },
      { file: "segreto-altro-spazio.pdf" },
      { file: "nota.txt" },
    ]);

    expect(await system.run.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({
      status: "completed",
      error: null,
    });
    for (const refused of results.slice(0, 4)) {
      expect(refused).toMatchObject({ error: expect.stringContaining("No attachment") });
      expect(JSON.stringify(refused)).not.toContain("Dato");
    }
    expect(text(results[4])).toContain("Nota inventata della chat.");
    // Nothing of the other chat reached the run: its level is the chat's own, Privato.
    expect(await koalaRunDataLevel(prisma, run.id)).toBe("privato");
    expect(await loggedLevel(run.id)).toEqual({ dataClass: "privato", outcome: "completed" });
  });
});
