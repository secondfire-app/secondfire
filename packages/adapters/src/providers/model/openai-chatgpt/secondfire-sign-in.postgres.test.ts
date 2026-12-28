import { randomUUID } from "node:crypto";
import { asSystem, createDb, runAsTenant } from "@secondfire/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EncryptedSecretStore } from "../../../secrets/secrets.js";
import { answering, FakeChatGpt, HOST_ID } from "./fake-service.test-support.js";
import { MODEL_SIGN_IN_HOST_ID_ENV, OPENAI_CHATGPT_PROVIDER_ID } from "./provider-id.js";
import type { ChatGptPlanCredential } from "./sign-in.js";
import { createChatGptPlanLogin } from "./sign-in.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("ChatGPT app access across processes (PostgreSQL)", () => {
  const databases: ReturnType<typeof createDb>[] = [];
  const users: string[] = [];
  const secrets = new EncryptedSecretStore("test-only-encryption-key");
  let service: FakeChatGpt;

  beforeEach(async () => {
    vi.stubEnv(MODEL_SIGN_IN_HOST_ID_ENV, HOST_ID);
    service = await FakeChatGpt.create();
    vi.stubGlobal("fetch", service.fetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    const [first] = databases;
    if (first) {
      const prisma = asSystem(first.prisma);
      await prisma.organization.deleteMany({ where: { id: { in: users } } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    }
    for (const db of databases) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  });

  /** One API or worker process: its own module state and connection. */
  async function processOf() {
    const db = createDb(databaseUrl!, { poolMax: 1 });
    databases.push(db);
    vi.resetModules();
    return {
      prisma: db.prisma,
      logins: await import("../../../runtime/pi/models/pi-oauth.js"),
      modelSecret: await import("../../../models/model-secret.js"),
      refresh: await import("../../../models/model-credential-refresh.js"),
    };
  }

  /** A person whose saved sign-in is due for a refresh. */
  async function seed(owner: Awaited<ReturnType<typeof processOf>>) {
    const id = randomUUID();
    users.push(id);
    const system = asSystem(owner.prisma);
    await system.user.create({
      data: { id, name: "Test", email: `${id}@example.test`, emailVerified: true },
    });
    await system.organization.create({
      data: { id, name: "Test", slug: id, createdAt: new Date() },
    });
    await system.space.create({
      data: { id, organizationId: id, name: "Test", isDefault: true },
    });
    const signedIn = await createChatGptPlanLogin()(answering((link) => service.approve(link)));
    const credential = { ...signedIn, expires: Date.now() - 1 };
    const plaintext = owner.modelSecret.serializeModelSecret({ kind: "oauth", credential });
    const stored = await secrets.put(plaintext, {
      operationId: "test",
      traceId: "test",
      spaceId: id,
      userId: id,
      signal: new AbortController().signal,
    });
    await system.secret.create({
      data: { id: stored.id, userId: id, kind: "model", ciphertext: stored.ciphertext },
    });
    const connection = await system.userModelCredential.create({
      data: {
        userId: id,
        provider: OPENAI_CHATGPT_PROVIDER_ID,
        label: "ChatGPT",
        secretId: stored.id,
      },
    });
    const saved = async () => {
      const row = await system.secret.findUniqueOrThrow({ where: { id: stored.id } });
      return owner.modelSecret.parseModelSecret(await secrets.load(row.ciphertext, stored.id));
    };
    const scope = { userId: id, spaceId: id };
    const model = { id: connection.id, secretId: stored.id };
    const resolveIn = (runner: Awaited<ReturnType<typeof processOf>>) =>
      runAsTenant(scope, () =>
        runner.refresh.resolveStoredModelAuth(
          runner.prisma,
          secrets,
          scope,
          model,
          plaintext,
          OPENAI_CHATGPT_PROVIDER_ID,
        ),
      );
    return { scope, credential, saved, resolveIn };
  }

  it("spends a refresh token once when the API and a worker need it together", async () => {
    const api = await processOf();
    const worker = await processOf();
    const { saved, resolveIn } = await seed(api);
    const [first, second] = await Promise.all([resolveIn(api), resolveIn(worker)]);
    expect(first.apiKey).toBe(second.apiKey);
    // The service ends the whole sign-in when a spent token comes back.
    expect(service.grants[0]?.dead).toBeUndefined();
    expect(await saved()).toMatchObject({ credential: { refresh: service.grants[0]?.refresh } });
  });

  it("keeps the registration, and no token, once the sign-in ends", async () => {
    const api = await processOf();
    const { credential, saved, resolveIn } = await seed(api);
    const grant = service.grants[0];
    if (grant) grant.dead = "refresh_token_expired";
    await expect(resolveIn(api)).rejects.toThrow();
    expect(await saved()).toEqual({
      kind: "oauth",
      reconnectRequired: true,
      signInAgain: { clientId: credential.clientId, accountId: credential.accountId },
    });
  });

  it("finishes on another process with the registration it began with", async () => {
    const before = await processOf();
    const after = await processOf();
    const { scope, credential } = await seed(before);
    const persist = async (input: { credential: unknown }) =>
      input.credential as ChatGptPlanCredential;
    const loginsOf = (owner: typeof before) =>
      new owner.logins.PiOAuthLogins<ChatGptPlanCredential>(undefined, {
        prisma: owner.prisma,
        secrets,
      });
    const started = await runAsTenant(scope, () =>
      loginsOf(before).begin({
        ...scope,
        provider: OPENAI_CHATGPT_PROVIDER_ID,
        signInAgain: { clientId: credential.clientId, accountId: credential.accountId },
        persist,
      }),
    );
    const link = new URL(started.verificationUri);
    expect(link.searchParams.get("client_id")).toBe(credential.clientId);
    const later = loginsOf(after);
    await runAsTenant(scope, () =>
      later.submit(started.loginId, scope, service.approve(started.verificationUri), persist),
    );
    const finished = await vi.waitFor(async () => {
      const result = await runAsTenant(scope, () => later.finish(started.loginId, scope));
      if (result.status === "pending") throw new Error("pending");
      return result;
    });
    expect(finished).toMatchObject({
      status: "connected",
      value: { clientId: credential.clientId, accountId: credential.accountId },
    });
  });
});
