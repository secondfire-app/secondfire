import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import {
  EncryptedSecretStore,
  KOALA_PRACTICE_CHAT_PURPOSE,
  koalaAllowedModels,
  koalaTargetDenial,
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
/** The client company’s subscription, signed in with OAuth (invented). */
const COMPANY_OAUTH = {
  type: "oauth" as const,
  access: "sk-ant-oat-inventato-del-commercialista",
  refresh: "rinnovo-inventato-del-commercialista",
  expires: Date.now() + 3_600_000,
};
const LOCAL = "modello-locale-dell-installazione";

/** Records each model request (with its key) and answers in the chain's JSON. */
function recordingRuntime(
  requests: AgentRunRequest[],
  rejectCredential: () => boolean,
): AgentRuntime {
  return {
    describe: () => ({ id: "registro", capabilities: {} }) as ReturnType<AgentRuntime["describe"]>,
    abort: async () => undefined,
    async *run(request) {
      requests.push(request);
      if (rejectCredential()) throw Object.assign(new Error("invalid_api_key"), { status: 401 });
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
 * client company designates a connection for its practices. Without one the owner receives
 * a notice and the question stops before the provider runs.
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
  const companyOAuthLogins = new PiOAuthLogins<never>(async (_provider, _type, interaction) => {
    interaction.notify?.({
      type: "auth_url",
      url: "https://claude.ai/oauth/authorize?inventato=1",
    });
    await interaction.prompt({ type: "manual_code", message: "Codice" } as never);
    return COMPANY_OAUTH;
  });
  const saved = {
    providers: process.env.KOALA_MODEL_PROVIDERS,
    local: process.env.RAKAZO_LOCAL_MODELS,
    localUrl: process.env.RAKAZO_LOCAL_MODELS_URL,
    provider: process.env.RAKAZO_MODEL_PROVIDER,
    model: process.env.RAKAZO_MODEL,
  };
  let rejectCredential = false;
  let beforeCompletion: (() => Promise<void>) | undefined;
  const router = () => {
    return createRouter({
      prisma: db.prisma,
      secrets,
      artifacts,
      env: {},
      modelConnectionFetch: async () => new Response("{}", { status: 200 }),
      oauthLogins: companyOAuthLogins,
      practiceChatModel: async (
        writer: Parameters<ReturnType<typeof koalaPracticeChatModelResolver>>[0],
      ) => {
        const model = await koalaPracticeChatModelResolver({
          prisma: db.prisma,
          runtime: recordingRuntime(requests, () => rejectCredential),
          secretStore: secrets,
        })(writer);
        if (beforeCompletion) await beforeCompletion();
        return model;
      },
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
    await runAsSystem("test: designate the company owner", () =>
      db.prisma.member.updateMany({
        where: { userId: a.people.owner, organizationId: a.organizationId },
        data: { role: "owner" },
      }),
    );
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

  const selectedModel = (provider: string, method: "oauth" | "api-key") =>
    koalaAllowedModels().find(
      (item) => item.provider === provider && !koalaTargetDenial(provider, item.id, method),
    )!.id;
  const ask = () =>
    consultant().practiceChat.send({
      spaceId: a.spaceId,
      practiceId,
      text: "Qual è il canone inventato?",
      askAgent: true,
    });
  let activeKey = "";

  it("stops without a charge and leaves a durable notice for the owner when no company model is designated", async () => {
    requests.length = 0;
    expect(await consultant().practiceChat.model({ spaceId: a.spaceId, practiceId })).toMatchObject(
      {
        model: null,
        choices: [],
        subscriptions: [],
      },
    );
    const answer = await ask();
    expect(answer.agent).toMatchObject({ status: "no_model" });
    expect(answer.agent?.detail).toContain("senza addebiti");
    expect(answer.reply).toBeNull();
    expect(requests).toEqual([]);
    expect((await decisions()).filter((d) => d.userId === a.people.consultant)).toEqual([]);
    expect(await company("owner").models.organizationConnections.available()).toMatchObject({
      practiceModelNotice: true,
    });
  });

  it("allows only company managers to connect a key and choose it for the client’s practices", async () => {
    const modelId = selectedModel("openai", "api-key");
    const input = { provider: "openai", modelId, apiKey: COMPANY_KEY, label: "Cliente A" };
    await expect(company("memberA").models.connect(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      consultant().practiceChat.connectModel({ ...input, apiKey: CONSULTANT_KEY }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const companyConnection = await company("owner").models.organizationConnections.create(input);
    activeKey = companyConnection.id;
    await expect(
      company("memberA").models.organizationConnections.selectForPractices({ id: activeKey }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await company("owner").models.organizationConnections.selectForPractices({ id: activeKey });
    expect(await company("owner").models.organizationConnections.available()).toMatchObject({
      practiceModelNotice: false,
    });
    expect(
      await runAsSystem("test: no personal credentials stored", () =>
        db.prisma.userModelCredential.count({
          where: { userId: { in: [a.people.owner, a.people.consultant] } },
        }),
      ),
    ).toBe(0);
  });

  it("uses only the selected client connection for both writers and rejects another client’s practice", async () => {
    requests.length = 0;
    for (const result of [
      await ask(),
      await company("owner").practiceChat.send({
        practiceId,
        text: "Canone del cliente?",
        askAgent: true,
      }),
    ])
      expect(result.agent?.status).toBe("answered");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(request.model).toMatchObject({
        apiKey: COMPANY_KEY,
        connectionId: "organization:" + activeKey,
        billing: "organization",
      });
      expect(JSON.stringify(request.model)).not.toContain(CONSULTANT_KEY);
      expect(JSON.stringify(request.model)).not.toContain(OWNER_KEY);
    }
    const theirs = (await decisions()).filter((d) => d.userId === a.people.consultant);
    expect(theirs.length).toBeGreaterThan(0);
    expect(
      theirs.every(
        (row) => row.purpose === KOALA_PRACTICE_CHAT_PURPOSE && row.usedProvider === "openai",
      ),
    ).toBe(true);
    const b = await seedKoalaPracticeCompany(db.prisma, "secondo-cliente");
    const other = createRouterClient(router(), {
      context: { actor: koalaPracticeActor(b, "owner"), sessionId: "cliente-b" },
    });
    const practiceB = (await other.practices.create({ clientName: "B", title: "Riservata B" }))
      .practice.id;
    await expect(
      consultant().practiceChat.model({ spaceId: b.spaceId, practiceId: practiceB }),
    ).rejects.toThrow();
    await expect(
      consultant().practiceChat.model({ spaceId: b.spaceId, practiceId }),
    ).rejects.toThrow();
  });

  it("reports a provider-revoked company key to the consultant and the owner without trying another payer", async () => {
    requests.length = 0;
    rejectCredential = true;
    try {
      const result = await ask();
      expect(result.agent).toMatchObject({ status: "no_model" });
      expect(result.agent?.detail).toContain("senza addebiti");
      expect(result.reply).toBeNull();
      expect(requests.map((request) => request.model.connectionId)).toEqual([
        "organization:" + activeKey,
      ]);
      expect(await company("owner").models.organizationConnections.available()).toMatchObject({
        practiceModelNotice: true,
      });
    } finally {
      rejectCredential = false;
    }
  });

  it("stops a revocation between resolution and the first call without charging the company", async () => {
    requests.length = 0;
    beforeCompletion = async () => {
      await company("owner").models.organizationConnections.selectForPractices({ id: null });
    };
    try {
      const result = await ask();
      expect(result.agent?.status).toBe("no_model");
      expect(result.agent?.detail).toContain("senza addebiti");
      expect(requests).toEqual([]);
      expect(await company("owner").models.organizationConnections.available()).toMatchObject({
        practiceModelNotice: true,
      });
    } finally {
      beforeCompletion = undefined;
    }
  });

  it("lets a company administrator sign in with OAuth, while the consultant and members cannot start their own sign-in", async () => {
    const input = {
      provider: "anthropic",
      modelId: selectedModel("anthropic", "oauth"),
      codePage: true,
    };
    await expect(consultant().practiceChat.beginOAuth(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(company("memberA").models.beginOAuth(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const api = company("owner").models;
    const begun = await api.beginOAuth(input);
    await api.submitOAuthCode({ loginId: begun.loginId, code: "codice-inventato" });
    const waitForSignIn = async (loginId: string) => {
      const completed = () => api.completeOAuth({ loginId });
      let outcome = await completed();
      await expect
        .poll(
          async () => {
            if (outcome.status === "pending") outcome = await completed();
            return outcome.status;
          },
          { timeout: 10_000 },
        )
        .not.toBe("pending");
      expect(outcome).toMatchObject({ status: "ready" });
    };
    await waitForSignIn(begun.loginId);
    const connection = await api.finishOAuth({ loginId: begun.loginId });
    const oauthOption = (await api.organizationConnections.available()).practiceOptions?.find(
      (option) => option.label.endsWith(" · " + input.modelId),
    );
    expect(oauthOption).toBeDefined();
    await api.organizationConnections.selectForPractices({ id: oauthOption!.id });
    requests.length = 0;
    expect((await ask()).agent?.status).toBe("answered");
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(request.model.oauth?.credential.access).toBe(COMPANY_OAUTH.access);
      expect(request.model.connectionId).toBe(connection.id);
      expect(request.model.billing).toBe("organization");
    }
    const renewal = await api.beginOAuth({ ...input, credentialId: connection.id });
    await api.submitOAuthCode({ loginId: renewal.loginId, code: "rinnovo-inventato" });
    await waitForSignIn(renewal.loginId);
    expect((await api.finishOAuth({ loginId: renewal.loginId })).id).toBe(connection.id);
    expect((await api.organizationConnections.available()).practiceModelId).toBe(oauthOption!.id);
    await api.organizationConnections.remove({ id: connection.id });
  });

  it("stops after revocation even when the company still has a different connected model", async () => {
    requests.length = 0;
    expect((await ask()).agent?.status).toBe("no_model");
    expect(requests).toEqual([]);
    expect(await company("owner").models.organizationConnections.available()).toMatchObject({
      practiceModelNotice: true,
    });
  });
});
