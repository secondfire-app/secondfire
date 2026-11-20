import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import {
  createRunExecutor,
  EncryptedSecretStore,
  KOALA_PRACTICE_CHAT_PURPOSE,
  LocalArtifactStore,
  PiOAuthLogins,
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
import { koalaPracticeChatModelResolver } from "./koala-practice-chat-model.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/** Invented keys: whose key a call carries is the whole question of blocco C. */
const COMPANY_KEY = "sk-chiave-inventata-dell-azienda-0001";
const CONSULTANT_KEY = "sk-chiave-inventata-del-commercialista-0002";
const OWNER_KEY = "sk-chiave-inventata-del-titolare-0003";
/** The consultant's own subscription, signed in with OAuth (invented). */
const CONSULTANT_OAUTH = {
  type: "oauth" as const,
  access: "sk-ant-oat-inventato-del-commercialista",
  refresh: "rinnovo-inventato-del-commercialista",
  expires: Date.now() + 3_600_000,
};
const LOCAL = "modello-locale-dell-installazione";

/** Records each model request (with its key) and answers in the chain's JSON. */
function recordingRuntime(requests: AgentRunRequest[]): AgentRuntime {
  return {
    describe: () => ({ id: "registro", capabilities: {} }) as ReturnType<AgentRuntime["describe"]>,
    abort: async () => undefined,
    async *run(request) {
      requests.push(request);
      const task = (JSON.parse(request.prompt) as { task?: string }).task;
      yield {
        type: "done",
        text:
          task === "reread"
            ? JSON.stringify({ chosen: ["r1"] })
            : JSON.stringify({ answer: "Il canone inventato è 500 euro al mese.", citations: [] }),
      } as never;
    },
  };
}

/**
 * Chat di pratica, blocco C, on PostgreSQL with the restricted login and the real executor: the
 * consultant's question runs on the consultant's own connection, never on the company's
 * credentials, credits or connections, and without one the chat says so and nothing runs.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice chat: who pays", () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  let artifacts: LocalArtifactStore;
  let a: KoalaPracticeCompany;
  let practiceId = "";
  const requests: AgentRunRequest[] = [];
  const secrets = new EncryptedSecretStore("chiave-inventata-del-registro-segreti");
  /** The provider's sign-in, faked: a link, then the pasted code, then the subscription. */
  const consultantOAuthLogins = new PiOAuthLogins<never>(async (_provider, _type, interaction) => {
    interaction.notify?.({
      type: "auth_url",
      url: "https://claude.ai/oauth/authorize?inventato=1",
    });
    await interaction.prompt({ type: "manual_code", message: "Codice" } as never);
    return CONSULTANT_OAUTH;
  });
  const saved = {
    providers: process.env.KOALA_MODEL_PROVIDERS,
    local: process.env.RAKAZO_LOCAL_MODELS,
    localUrl: process.env.RAKAZO_LOCAL_MODELS_URL,
    provider: process.env.RAKAZO_MODEL_PROVIDER,
    model: process.env.RAKAZO_MODEL,
  };
  const router = () => {
    const executor = createRunExecutor({
      prisma: db.prisma,
      secretStore: secrets,
      secrets: [],
      // The company's own key, for everything the deployment pays for.
      deploymentModelKey: COMPANY_KEY,
      deploymentModelConfigured: true,
      runtime: recordingRuntime(requests),
      dataDir: root,
    } as never);
    return createRouter({
      prisma: db.prisma,
      secrets,
      artifacts,
      env: {},
      modelConnectionFetch: async () => new Response("{}", { status: 200 }),
      consultantOAuthLogins,
      practiceChatModel: koalaPracticeChatModelResolver({
        prisma: db.prisma,
        runtime: recordingRuntime(requests),
        resolveModel: executor.resolveModel,
        resolveConnectedModel: executor.resolveConnectedModel,
      }),
    } as unknown as RouterDeps);
  };
  const company = (person: KoalaPracticePerson) =>
    createRouterClient(router(), {
      context: { actor: koalaPracticeActor(a, person), sessionId: "chi-paga" },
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
        sessionId: "chi-paga-consulente",
      },
    });
  const decisions = () =>
    runAsSystem(
      "test: gateway records",
      () =>
        db.prisma.$queryRaw<
          Array<{ purpose: string; userId: string; usedProvider: string | null }>
        >`
        SELECT purpose, "userId", "usedProvider" FROM koala_model_decisions
        WHERE "spaceId" = ${a.spaceId} ORDER BY "createdAt"`,
    );

  beforeAll(async () => {
    process.env.KOALA_MODEL_PROVIDERS = "openai:api-key,anthropic:oauth";
    // The installation's own local model, and a deployment model the company pays for.
    process.env.RAKAZO_LOCAL_MODELS = LOCAL;
    process.env.RAKAZO_LOCAL_MODELS_URL = "http://127.0.0.1:9/v1";
    process.env.RAKAZO_MODEL_PROVIDER = "local";
    process.env.RAKAZO_MODEL = LOCAL;
    db = createDb(process.env.DATABASE_URL!);
    root = await mkdtemp(join(tmpdir(), "koala-chat-paga-"));
    artifacts = new LocalArtifactStore(root);
    a = await seedKoalaPracticeCompany(db.prisma, "chi-paga");
    practiceId = (
      await company("owner").practices.create({
        clientName: "Cliente inventato",
        title: "Locazione inventata",
      })
    ).practice.id;
    await company("owner").practices.addPerson({
      practiceId,
      userId: a.people.consultant,
      role: "consultant",
    });
    await company("owner").practiceChat.setAgent({ practiceId, botId: a.botId });
    await company("owner").practiceChat.upload({
      practiceId,
      fileName: "contratto.pdf",
      mimeType: KOALA_PDF_MIME_TYPE,
      contentBase64: Buffer.from(
        inventedPdf([["Il canone inventato della locazione è 500 euro al mese."]]),
      ).toString("base64"),
    });
  });
  afterAll(async () => {
    process.env.KOALA_MODEL_PROVIDERS = saved.providers;
    process.env.RAKAZO_LOCAL_MODELS = saved.local;
    process.env.RAKAZO_LOCAL_MODELS_URL = saved.localUrl;
    process.env.RAKAZO_MODEL_PROVIDER = saved.provider;
    process.env.RAKAZO_MODEL = saved.model;
    await db?.pool.end();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("tells the consultant without a model how to connect one, and runs nothing", async () => {
    const status = await consultant().practiceChat.model();
    expect(status).toMatchObject({ side: "consultant", model: null });
    expect(status.choices.map((choice) => choice.provider)).toEqual(["openai"]);
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
    expect(sent.agent).toMatchObject({ status: "no_model" });
    expect(sent.agent?.detail).toContain("Collega il tuo modello");
    expect(sent.reply).toBeNull();
    // Neither the company's deployment model nor its local model stood in.
    expect(requests).toEqual([]);
    expect((await decisions()).filter((d) => d.userId === a.people.consultant)).toEqual([]);
  });

  it("lets a company person ask with their own connections, as in any chat today", async () => {
    const { choices } = await consultant().practiceChat.model();
    await company("owner").models.connect({
      provider: "openai",
      apiKey: OWNER_KEY,
      modelId: choices[0]!.models[0]!,
    });
    const sent = await company("owner").practiceChat.send({
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("answered");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) expect(request.model.apiKey).toBe(OWNER_KEY);
    // Company people connect their models in Settings, not here.
    await expect(
      company("owner").practiceChat.connectModel({
        provider: "openai",
        modelId: "gpt-inventato",
        apiKey: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("runs the consultant's question on the consultant's own key only", async () => {
    const { choices } = await consultant().practiceChat.model();
    const modelId = choices[0]!.models[0]!;
    await expect(
      consultant().practiceChat.connectModel({ provider: "openai", modelId: LOCAL, apiKey: "x" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const connected = await consultant().practiceChat.connectModel({
      provider: "openai",
      modelId,
      apiKey: CONSULTANT_KEY,
    });
    expect(connected.model).toMatchObject({ provider: "openai", modelId });
    requests.length = 0;
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("answered");
    expect(sent.reply?.text).toContain("500 euro");
    expect(requests.length).toBeGreaterThan(0);
    const own = await runAsSystem("test: the consultant's connection", () =>
      db.prisma.userModelCredential.findMany({
        where: { userId: a.people.consultant },
        select: { id: true, provider: true },
      }),
    );
    expect(own).toEqual([{ id: expect.any(String), provider: "openai" }]);
    for (const request of requests) {
      expect(request.model).toMatchObject({
        provider: "openai",
        id: modelId,
        apiKey: CONSULTANT_KEY,
        connectionId: own[0]!.id,
      });
      expect(JSON.stringify(request.model)).not.toContain(COMPANY_KEY);
      expect(request.model.callObserver).toBeUndefined();
      expect(request.gatewayPurpose).toBe(KOALA_PRACTICE_CHAT_PURPOSE);
    }
    // Koala Gateway recorded the consultant's calls under the chat's purpose, on their provider.
    const theirs = (await decisions()).filter((d) => d.userId === a.people.consultant);
    expect(theirs.length).toBeGreaterThan(0);
    expect(new Set(theirs.map((d) => `${d.purpose}|${d.usedProvider}`))).toEqual(
      new Set([`${KOALA_PRACTICE_CHAT_PURPOSE}|openai`]),
    );
    // The key sits in the consultant's own account, not in the company.
    const stored = await runAsSystem("test: where the key is", () =>
      db.prisma.secret.findMany({
        where: { userId: a.people.consultant },
        select: { spaceId: true },
      }),
    );
    expect(stored).toEqual([{ spaceId: null }]);
  });

  it("lets the consultant sign in to a subscription of their own, never the company's", async () => {
    const { subscriptions } = await consultant().practiceChat.model();
    const claude = subscriptions.find((entry) => entry.provider === "anthropic");
    expect(claude?.label).toBe("Claude");
    // Company people sign in from Settings, not here.
    await expect(
      company("owner").practiceChat.beginOAuth({
        provider: "anthropic",
        modelId: claude!.models[0]!,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const begun = await consultant().practiceChat.beginOAuth({
      provider: "anthropic",
      modelId: claude!.models[0]!,
      codePage: true,
    });
    expect(begun.mode).toBe("auth-url");
    // Another consultant session cannot touch this sign-in.
    await consultant().practiceChat.submitOAuthCode({
      loginId: begun.loginId,
      code: "codice-inventato",
    });
    let state = await consultant().practiceChat.completeOAuth({ loginId: begun.loginId });
    for (let tries = 0; state.status === "pending" && tries < 100; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      state = await consultant().practiceChat.completeOAuth({ loginId: begun.loginId });
    }
    expect(state.status).toBe("ready");
    const finished = await consultant().practiceChat.finishOAuth({ loginId: begun.loginId });
    expect(finished.model).toMatchObject({ provider: "anthropic", modelId: claude!.models[0] });
    // Saved in the consultant's account; the sign-in left no row in the company's space.
    const own = await runAsSystem("test: the consultant's subscription", async () => ({
      credentials: await db.prisma.userModelCredential.findMany({
        where: { userId: a.people.consultant, provider: "anthropic" },
        select: { id: true },
      }),
      secrets: await db.prisma.secret.findMany({
        where: { userId: a.people.consultant },
        select: { spaceId: true },
      }),
      sessions: await db.prisma.modelOAuthSession.count({ where: { userId: a.people.consultant } }),
      companySessions: await db.prisma.modelOAuthSession.count({ where: { spaceId: a.spaceId } }),
    }));
    expect(own.credentials).toHaveLength(1);
    expect(own.secrets.every((secret) => secret.spaceId === null)).toBe(true);
    expect([own.sessions, own.companySessions]).toEqual([0, 0]);
    requests.length = 0;
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("answered");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(request.model).toMatchObject({
        provider: "anthropic",
        connectionId: own.credentials[0]!.id,
      });
      expect(request.model.oauth?.credential.access).toBe(CONSULTANT_OAUTH.access);
      const carried = JSON.stringify(request.model);
      for (const other of [COMPANY_KEY, OWNER_KEY, CONSULTANT_KEY])
        expect(carried).not.toContain(other);
    }
    const theirs = (await decisions()).filter((d) => d.userId === a.people.consultant).at(-1);
    expect(theirs).toMatchObject({
      purpose: KOALA_PRACTICE_CHAT_PURPOSE,
      usedProvider: "anthropic",
    });
  });

  it("never falls back on the company when the consultant's connection is gone", async () => {
    await runAsSystem("test: the consultant removes their connection", () =>
      db.prisma.userModelCredential.deleteMany({ where: { userId: a.people.consultant } }),
    );
    requests.length = 0;
    const sent = await consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "E adesso?",
      askAgent: true,
    });
    expect(sent.agent?.status).toBe("no_model");
    expect(requests).toEqual([]);
  });
});
