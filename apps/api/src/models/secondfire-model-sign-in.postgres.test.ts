import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import {
  EncryptedSecretStore,
  OPENAI_CHATGPT_PROVIDER_ID,
  resolveStoredModelAuth,
  serializeModelSecret,
} from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { asSystem, createDb, runAsTenant } from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answering,
  FakeChatGpt,
  HOST_ID,
} from "../../../../packages/adapters/src/providers/model/openai-chatgpt/fake-service.test-support.js";
import { createChatGptPlanLogin } from "../../../../packages/adapters/src/providers/model/openai-chatgpt/sign-in.js";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { endingSignIns } from "./secondfire-model-sign-in.js";

const databaseUrl = process.env.DATABASE_URL;
const suite = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

suite("disconnecting ChatGPT app access during a refresh (PostgreSQL)", () => {
  const secrets = new EncryptedSecretStore("test-only-encryption-key");
  const users: string[] = [];
  /** The API and the worker, each with its own connections. */
  let api: ReturnType<typeof createDb>;
  let worker: ReturnType<typeof createDb>;
  let service: FakeChatGpt;
  /** The refresh has reached the provider, which answers once released. */
  let asked: ReturnType<typeof deferred<void>>;
  let release: ReturnType<typeof deferred<void>>;

  beforeAll(() => {
    api = createDb(databaseUrl!);
    worker = createDb(databaseUrl!);
  });
  beforeEach(async () => {
    vi.stubEnv("SECONDFIRE_MODEL_SIGN_IN_HOST_ID", HOST_ID);
    service = await FakeChatGpt.create();
    asked = deferred();
    release = deferred();
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (String(init?.body).includes("grant_type=refresh_token")) {
        asked.resolve();
        await release.promise;
      }
      return service.fetch(input, init);
    });
  });
  afterEach(() => {
    release.resolve();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    const system = asSystem(api.prisma);
    await system.organization.deleteMany({ where: { id: { in: users } } });
    await system.user.deleteMany({ where: { id: { in: users } } });
    for (const db of [api, worker]) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  });

  /** A saved sign-in whose refresh the worker has just started. */
  async function refreshing() {
    const id = randomUUID();
    users.push(id);
    const system = asSystem(api.prisma);
    const email = `${id}@example.test`;
    await system.user.create({ data: { id, name: "Test", email, emailVerified: true } });
    await system.organization.create({
      data: { id, name: "Test", slug: id, createdAt: new Date() },
    });
    await system.space.create({ data: { id, organizationId: id, name: "Test", isDefault: true } });
    const signedIn = await createChatGptPlanLogin()(answering((link) => service.approve(link)));
    const plaintext = serializeModelSecret({
      kind: "oauth",
      credential: { ...signedIn, expires: Date.now() - 1 },
    });
    const scope = { userId: id, spaceId: id };
    const { ciphertext } = await secrets.put(
      plaintext,
      { ...scope, operationId: "test", traceId: "test", signal: new AbortController().signal },
      { recordId: id },
    );
    await system.secret.create({ data: { id, userId: id, kind: "model", ciphertext } });
    const provider = OPENAI_CHATGPT_PROVIDER_ID;
    await system.userModelCredential.create({
      data: { id, userId: id, provider, label: "ChatGPT", secretId: id },
    });
    const refresh = runAsTenant(scope, () =>
      resolveStoredModelAuth(
        worker.prisma,
        secrets,
        scope,
        { id, secretId: id },
        plaintext,
        provider,
      ),
    );
    // Both outcomes are read below; neither may surface as unhandled before that.
    const refreshed = refresh.then(
      () => "saved",
      () => "lost",
    );
    await asked.promise;
    return { scope, provider, email, refreshed, before: signedIn.refresh };
  }

  /** Whether another transaction is waiting for the lock of this sign-in's refresh. */
  const lockWaited = async (secretId: string) => {
    const rows = await asSystem(worker.prisma).$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted
        AND objid = (hashtext(${secretId})::bigint & 4294967295)::oid`;
    if (!rows[0]?.waiting) throw new Error("not waiting yet");
  };

  it("waits for the refresh, then ends the newest token", async () => {
    const { scope, provider, email, refreshed, before } = await refreshing();
    const actor: Actor = { ...scope, email, isDeploymentOwner: false };
    const deps = { prisma: api.prisma, secrets, oauthLogins: { cancelProvider: async () => {} } };
    const { models } = createRouterClient(createRouter(deps as unknown as RouterDeps), {
      context: { actor },
    });
    const disconnected = runAsTenant(scope, () => models.disconnect({ provider }));
    await Promise.race([vi.waitFor(() => lockWaited(scope.userId)), disconnected]);
    release.resolve();
    expect(await disconnected).toEqual({ ok: true });
    expect(await refreshed).toBe("saved");
    const newest = service.grants[0]?.refresh;
    expect(newest).not.toBe(before);
    expect(service.revoked).toEqual([newest]);
    expect(service.grants[0]?.dead).toBeDefined();
    expect(await asSystem(api.prisma).secret.count({ where: { id: scope.userId } })).toBe(0);
  });

  it("disconnects anyway, and says so, when the refresh takes too long", async () => {
    const { scope, provider, refreshed } = await refreshing();
    const { userId } = scope;
    const signIns = endingSignIns({ prisma: api.prisma, secrets }, userId, provider, 200);
    await runAsTenant(scope, () =>
      signIns.remove(() =>
        api.prisma.$transaction(async (tx) => {
          await signIns.read(tx, [{ provider, secretId: userId }]);
          await tx.userModelCredential.deleteMany({ where: { userId } });
          await tx.secret.deleteMany({ where: { id: userId } });
        }, signIns.transaction),
      ),
    );
    release.resolve();
    // Its new token was never saved, so nobody can end it from here.
    expect(await refreshed).toBe("lost");
    expect(await runAsTenant(scope, () => signIns.finish())).toBe(true);
  });
});
