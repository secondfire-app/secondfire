import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import {
  KOALA_PRACTICE_CHAT_PURPOSE,
  koalaGateway,
  koalaRuntimePracticeModel,
  LocalArtifactStore,
  PiAgentRuntime,
} from "@rakazo/adapters";
import { KOALA_PDF_MIME_TYPE } from "@rakazo/core";
import { inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { createDb, runAsSystem } from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaPracticeChatWriter } from "./koala-practice-chat-model.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const FAKE = "chat-livelli-finto";

/** A loopback chat-completions server answering the chain's JSON; it records each request. */
async function fakeModel() {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push(body);
      const reply = body.includes('\\"task\\":\\"reread\\"')
        ? '{"chosen":["r1"]}'
        : '{"answer":"Il canone inventato è 500 euro al mese.","citations":[]}';
      const emit = (delta: unknown, finish: string | null = null) =>
        response.write(
          `data: ${JSON.stringify({ id: "livelli", object: "chat.completion.chunk", created: 0, model: FAKE, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        );
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      emit({ role: "assistant" });
      emit({ content: reply });
      emit({}, "stop");
      response.end("data: [DONE]\n\n");
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/**
 * Chat di pratica with the levels (20/11): the agent's call carries the highest level of the
 * practice's documents it sends, on both of Koala Gateway's records (the chain's call and the
 * runtime's send), and a rule that refuses that level stops it before anything leaves.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat levels", () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  let artifacts: LocalArtifactStore;
  let model: Awaited<ReturnType<typeof fakeModel>>;
  let a: KoalaPracticeCompany;
  let practiceId = "";
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
    ids: process.env.KOALA_MODEL_IDS,
  };
  const router = () =>
    createRouter({
      prisma: db.prisma,
      artifacts,
      env: {},
      practiceChatModel: async (writer: KoalaPracticeChatWriter) =>
        koalaRuntimePracticeModel(
          new PiAgentRuntime({ gateway: koalaGateway(db.prisma) }),
          { provider: "local", id: FAKE } as never,
          writer,
        ),
    } as unknown as RouterDeps);
  const company = (person: KoalaPracticePerson) =>
    createRouterClient(router(), {
      context: { actor: koalaPracticeActor(a, person), sessionId: "livelli" },
    });
  const consultant = () =>
    createRouterClient(router(), {
      context: {
        actor: {
          userId: a.people.consultant,
          email: `${a.people.consultant}@example.test`,
          spaceId: "consultant",
          isDeploymentOwner: false,
        },
        sessionId: "livelli-consulente",
      },
    });
  const decisions = () =>
    runAsSystem(
      "test: gateway records",
      () =>
        db.prisma.$queryRaw<Array<{ dataClass: string; outcome: string; userId: string }>>`
        SELECT "dataClass", outcome, "userId" FROM koala_model_decisions
        WHERE "spaceId" = ${a.spaceId} AND purpose = ${KOALA_PRACTICE_CHAT_PURPOSE}
        ORDER BY "createdAt", id`,
    );

  beforeAll(async () => {
    model = await fakeModel();
    process.env.RAKAZO_LOCAL_MODELS = FAKE;
    process.env.RAKAZO_LOCAL_MODELS_URL = model.baseUrl;
    delete process.env.KOALA_MODEL_IDS;
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-chat-livelli-"));
    artifacts = new LocalArtifactStore(root);
    a = await seedKoalaPracticeCompany(db.prisma, "livelli-chat");
    practiceId = (
      await company("owner").practices.create({
        clientName: "Cliente inventato",
        title: "Locazione riservata inventata",
      })
    ).practice.id;
    await company("owner").practices.addPerson({
      practiceId,
      userId: a.people.consultant,
      role: "consultant",
    });
    await company("owner").practiceChat.setAgent({ practiceId, botId: a.botId });
    const sent = await company("owner").practiceChat.upload({
      practiceId,
      fileName: "contratto-riservato.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: Buffer.from(
        inventedPdf([["Il canone inventato della locazione è 500 euro al mese."]]),
      ).toString("base64"),
      level: "riservato",
    });
    expect(sent.message.document?.level).toBe("riservato");
  });
  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    if (saved.ids === undefined) delete process.env.KOALA_MODEL_IDS;
    else process.env.KOALA_MODEL_IDS = saved.ids;
    await model?.close();
    await db?.pool.end();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("carries Riservato on the chain's call and on the runtime's send", async () => {
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("answered");
    expect(sent.reply?.text).toContain("500 euro");
    expect(model.requests.length).toBeGreaterThan(0);
    const records = await decisions();
    // Each model call is recorded twice: the chain's decision and the runtime's send.
    expect(records.length).toBe(model.requests.length * 2);
    expect(new Set(records.map((r) => `${r.dataClass}|${r.outcome}|${r.userId}`))).toEqual(
      new Set([`riservato|completed|${a.people.consultant}`]),
    );
  });

  it("stops the question before anything leaves when the rule refuses Riservato", async () => {
    await runAsSystem(
      "test: the owner's rule for Riservato",
      () =>
        db.prisma.$executeRaw`UPDATE koala_level_rules SET providers = ARRAY['openai']
        WHERE "spaceId" = ${a.spaceId} AND level = 'riservato'`,
    );
    const before = model.requests.length;
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "E il canone di oggi?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("failed");
    expect(sent.agent?.detail).toContain("Messaggio non inviato: livello Riservato");
    expect(sent.reply).toBeNull();
    expect(model.requests.length).toBe(before);
    expect((await decisions()).at(-1)).toMatchObject({ dataClass: "riservato", outcome: "denied" });
  });
});
