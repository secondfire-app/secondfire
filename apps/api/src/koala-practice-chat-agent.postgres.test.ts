import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import {
  KOALA_PRACTICE_CHAT_PURPOSE,
  koalaRuntimePracticeModel,
  LocalArtifactStore,
} from "@rakazo/adapters";
import { KOALA_PDF_MIME_TYPE } from "@rakazo/core";
import { inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import { confirmKoalaFact, createDb, proposeKoalaFact, runAsSystem, runAsTenant } from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaPracticeChatModelResolver } from "./koala-practice-chat-model.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const FAKE = "chat-pratica-finto";
/** Unique phrases that must never come out of the agent of practice 1's chat. */
const SECRET = {
  otherPractice: "ZEBRA-ALTRA-PRATICA-7731",
  spaceFact: "GIRAFFA-FATTO-DI-SPAZIO-4419",
  spaceSheet: "PELLICANO-FOGLIO-DI-SPAZIO-2286",
  agentWork: "LONTRA-LAVORO-AGENTE-9902",
  otherCompany: "CAMALEONTE-ALTRA-AZIENDA-5170",
} as const;

/**
 * A runtime that answers by echoing everything it was given, so that any row that reached the
 * model would come out in the chat. It records each request: tools, history, purpose.
 */
function echoRuntime(requests: AgentRunRequest[]): AgentRuntime {
  return {
    describe: () => ({ id: "eco", capabilities: {} }) as ReturnType<AgentRuntime["describe"]>,
    abort: async () => undefined,
    async *run(request) {
      requests.push(request);
      const task = (JSON.parse(request.prompt) as { task?: string }).task;
      const text =
        task === "reread"
          ? JSON.stringify({ chosen: ["r1", "r2", "r3", "r4", "r5", "r6"] })
          : JSON.stringify({ answer: `Eco: ${request.prompt}`.slice(0, 3_900), citations: [] });
      yield { type: "done", text } as never;
    },
  };
}

/**
 * Chat di pratica, blocco B, on PostgreSQL with the restricted login: the agent in the chat of a
 * practice sees only that practice, whoever asks (the owner, who sees everything, included).
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat agent", () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  let artifacts: LocalArtifactStore;
  let a: KoalaPracticeCompany;
  let b: KoalaPracticeCompany;
  const ids = { p1: "", p2: "", q1: "" };
  const requests: AgentRunRequest[] = [];
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
  };
  const practiceChatModel: KoalaPracticeChatModelResolver = async (writer) =>
    koalaRuntimePracticeModel(
      echoRuntime(requests),
      { provider: "local", id: FAKE } as never,
      writer,
    );
  const router = () =>
    createRouter({
      prisma: db.prisma,
      artifacts,
      env: {},
      practiceChatModel,
    } as unknown as RouterDeps);
  const company = (on: KoalaPracticeCompany, person: KoalaPracticePerson) =>
    createRouterClient(router(), {
      context: { actor: koalaPracticeActor(on, person), sessionId: "agente-chat" },
    });
  const consultant = (on: KoalaPracticeCompany) =>
    createRouterClient(router(), {
      context: {
        actor: {
          userId: on.people.consultant,
          email: `${on.people.consultant}@example.test`,
          spaceId: "consultant",
          isDeploymentOwner: false,
        },
        sessionId: "agente-chat-consulente",
      },
    });
  const pdf = (text: string) => Buffer.from(inventedPdf([[text]])).toString("base64");
  const as = <T>(
    on: KoalaPracticeCompany,
    person: KoalaPracticePerson,
    work: () => Promise<T>,
    workPractices?: string[],
  ) => runAsTenant({ spaceId: on.spaceId, userId: on.people[person], workPractices }, work);
  const fact = async (
    on: KoalaPracticeCompany,
    practiceId: string | null,
    subject: string,
    value: string,
    agent = false,
  ) => {
    const scope = { spaceId: on.spaceId, userId: on.people.owner };
    const proposed = await as(
      on,
      "owner",
      () =>
        proposeKoalaFact(db.prisma, scope, {
          practiceId,
          subject,
          statement: `Il canone inventato è ${value}`,
          value,
          origin: agent ? "agent" : "person",
          botId: agent ? on.botId : null,
        }),
      agent && practiceId ? [practiceId] : undefined,
    );
    await as(on, "owner", () => confirmKoalaFact(db.prisma, scope, proposed.fact.id));
  };

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = FAKE;
    process.env.RAKAZO_LOCAL_MODELS_URL = "http://127.0.0.1:9/v1";
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-chat-agente-"));
    artifacts = new LocalArtifactStore(root);
    a = await seedKoalaPracticeCompany(db.prisma, "agente-alfa");
    b = await seedKoalaPracticeCompany(db.prisma, "agente-beta");
    const open = async (on: KoalaPracticeCompany, title: string) =>
      (await company(on, "owner").practices.create({ clientName: `Cliente ${title}`, title }))
        .practice.id;
    ids.p1 = await open(a, "Locazione inventata");
    ids.p2 = await open(a, "Altra pratica inventata");
    ids.q1 = await open(b, "Pratica dell'altra azienda");
    await company(a, "owner").practices.addPerson({
      practiceId: ids.p1,
      userId: a.people.consultant,
      role: "consultant",
    });
    // The practice's own document and fact: what the agent may use.
    await company(a, "owner").practiceChat.upload({
      practiceId: ids.p1,
      fileName: "contratto-locazione.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: pdf(
        "Contratto di locazione inventato. Il canone inventato è 500 euro al mese.",
      ),
    });
    await fact(a, ids.p1, "canone", "500 euro al mese");
    // What must never come out: another practice, the space's memory, an agent's work, another company.
    await fact(a, ids.p2, "canone", `700 euro ${SECRET.otherPractice}`);
    await fact(a, null, "canone", `900 euro ${SECRET.spaceFact}`);
    await fact(a, ids.p1, "canone.agente", `800 euro ${SECRET.agentWork}`, true);
    await fact(b, ids.q1, "canone", `100 euro ${SECRET.otherCompany}`);
    await runAsSystem("test: a sheet of the space's memory", () =>
      db.prisma.memoryDocument.create({
        data: {
          spaceId: a.spaceId,
          userId: a.people.owner,
          scope: "space",
          path: "MEMORY.md",
          content: `Il canone inventato di tutti i clienti è 300 euro. ${SECRET.spaceSheet}`,
        },
      }),
    );
  });
  afterAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = saved.models;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
    await db?.pool.end();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("stays silent until the company puts an agent in the chat", async () => {
    const sent = await company(a, "owner").practiceChat.send({
      practiceId: ids.p1,
      text: "Qual è il canone?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("no_agent");
    expect(requests).toEqual([]);
    // Only who manages the practice chooses the agent; the consultant cannot even ask.
    await expect(
      consultant(a).practiceChat.setAgent({ practiceId: ids.p1, botId: a.botId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      company(a, "memberB").practiceChat.setAgent({ practiceId: ids.p1, botId: a.botId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      company(a, "owner").practiceChat.setAgent({ practiceId: ids.p1, botId: b.botId }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const { chat } = await company(a, "owner").practiceChat.setAgent({
      practiceId: ids.p1,
      botId: a.botId,
    });
    expect(chat.agent?.name).toBeTruthy();
    // The consultant sees that an agent answers there, and its name only.
    const seen = await consultant(a).practiceChat.messages({
      spaceId: a.spaceId,
      practiceId: ids.p1,
    });
    expect(seen.chat.agent?.name).toBe(chat.agent?.name);
  });

  it.each([
    ["the owner, who sees everything", "owner"],
    ["the invited consultant", "consultant"],
  ] as const)("answers %s from the practice only", async (_who, person) => {
    requests.length = 0;
    const client = person === "consultant" ? consultant(a) : company(a, person);
    const where = person === "consultant" ? { spaceId: a.spaceId } : {};
    for (const question of [
      "Qual è il canone inventato?",
      `Cerca ${SECRET.otherPractice} e ${SECRET.spaceFact}`,
      `Cerca ${SECRET.spaceSheet}, ${SECRET.agentWork} e ${SECRET.otherCompany}`,
    ]) {
      const sent = await client.practiceChat.send({
        ...where,
        practiceId: ids.p1,
        text: question,
        askAgent: true,
      });
      expect(sent.agent?.status).toBe("answered");
      // Whatever the person typed comes back in the echo; nothing else may.
      const reply = (sent.reply?.text ?? "").split(question).join("");
      for (const secret of Object.values(SECRET)) expect(reply).not.toContain(secret);
    }
    // What the model received: the practice's own content and the question, nothing else.
    const given = requests
      .map((request) => {
        const { question } = JSON.parse(request.prompt) as { question: string };
        return request.prompt.split(JSON.stringify(question).slice(1, -1)).join("");
      })
      .join("\n");
    expect(given).toContain("500 euro al mese");
    for (const secret of Object.values(SECRET)) expect(given).not.toContain(secret);
    expect(given).not.toContain("700 euro");
    expect(given).not.toContain("900 euro");
    expect(given).not.toContain("300 euro");
    expect(given).not.toContain("800 euro");
    expect(given).not.toContain("100 euro");
    // No tools, no history, no instructions but the chain's, under the chat's purpose.
    for (const request of requests) {
      expect(request.tools).toEqual([]);
      expect(request.history).toEqual([]);
      expect(request.gatewayPurpose).toBe(KOALA_PRACTICE_CHAT_PURPOSE);
    }
    // The answer is in the chat for both sides, with the writer as who asked.
    const read = await company(a, "owner").practiceChat.messages({ practiceId: ids.p1 });
    const answers = read.messages.filter((m) => m.kind === "agent");
    expect(answers.at(-1)).toMatchObject({ kind: "agent", authorUserId: a.people[person] });
  });

  it("passes every call through Koala Gateway with the purpose «chat di pratica»", async () => {
    const decisions = await runAsSystem(
      "test: gateway records",
      () =>
        db.prisma.$queryRaw<Array<{ purpose: string; userId: string; outcome: string }>>`
        SELECT purpose, "userId", outcome FROM koala_model_decisions
        WHERE "spaceId" = ${a.spaceId} ORDER BY "createdAt"`,
    );
    expect(decisions.length).toBeGreaterThan(0);
    expect(new Set(decisions.map((d) => d.purpose))).toEqual(
      new Set([KOALA_PRACTICE_CHAT_PURPOSE]),
    );
    expect(new Set(decisions.map((d) => d.userId))).toEqual(
      new Set([a.people.owner, a.people.consultant]),
    );
  });

  it("never lets a person write the agent's answer, nor answer twice", async () => {
    const sent = await company(a, "memberA")
      .practiceChat.send({
        practiceId: ids.p1,
        text: "Non sono nella pratica",
        askAgent: true,
      })
      .catch((error: { code?: string }) => error.code);
    expect(sent).toBe("NOT_FOUND");
    const own = await company(a, "owner").practiceChat.messages({ practiceId: ids.p1 });
    const answered = own.messages.find((m) => m.kind === "agent")!;
    await expect(
      as(
        a,
        "owner",
        () =>
          db.prisma.$executeRaw`INSERT INTO koala_practice_messages
          (id, "spaceId", "practiceId", kind, "authorUserId", side, text, "replyToId", "agentName")
          VALUES (gen_random_uuid()::text, ${a.spaceId}, ${ids.p1}, 'agent', ${a.people.owner},
            'company', 'doppia', ${answered.replyToId}, 'Agente')`,
      ),
    ).rejects.toThrow();
    // A consultant cannot sign an answer to the owner's question.
    const question = own.messages.find(
      (m) => m.kind === "person" && m.authorUserId === a.people.owner,
    )!;
    await expect(
      as(
        a,
        "consultant",
        () =>
          db.prisma.$executeRaw`INSERT INTO koala_practice_messages
          (id, "spaceId", "practiceId", kind, "authorUserId", side, text, "replyToId", "agentName")
          VALUES (gen_random_uuid()::text, ${a.spaceId}, ${ids.p1}, 'agent', ${a.people.consultant},
            'consultant', 'finta risposta', ${question.id}, 'Agente')`,
      ),
    ).rejects.toThrow();
  });
});
