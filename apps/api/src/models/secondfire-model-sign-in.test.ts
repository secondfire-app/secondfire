import { createRouterClient } from "@orpc/server";
import { EncryptedSecretStore, serializeModelSecret } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { persistModelCredential } from "./model-credentials.js";
import { owner, setupModelSettings } from "./model-settings.test-support.js";
import { signInResult } from "./secondfire-model-sign-in.js";

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@secondfire.test",
  isDeploymentOwner: true,
};
const secrets = new EncryptedSecretStore("test-only-encryption-key");
const signedIn = {
  type: "oauth" as const,
  access: "access-fake",
  refresh: "refresh-fake",
  expires: Date.now() + 3_600_000,
  accountId: "account-fake",
};
const planSignIn = { ...signedIn, clientId: "app-fake", scopes: ["chatgpt.tokens.use.direct"] };

let revocations: string[];
let revokeStatus: number;

beforeEach(() => {
  vi.stubEnv("SECONDFIRE_MODEL_SIGN_IN_HOST_ID", "11111111-2222-4333-8444-555555555555");
  revocations = [];
  revokeStatus = 200;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/openid-configuration"))
      return Response.json({
        issuer: "https://auth.openai.com",
        revocation_endpoint: "https://auth.openai.com/oauth/revoke",
      });
    revocations.push(String(init?.body));
    return new Response(null, { status: revokeStatus });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** One saved connection. `shared` keeps its secret in use by a copy after the disconnect. */
async function api(
  credential: typeof signedIn,
  options: { shared?: boolean; unreadable?: string } = {},
) {
  const { ciphertext } = await secrets.put(
    serializeModelSecret({ kind: "oauth", credential }),
    {
      ...actor,
      operationId: "test",
      traceId: "test",
      signal: new AbortController().signal,
    },
    { recordId: "secret-1" },
  );
  const provider = "clientId" in credential ? "openai-chatgpt" : "openai-codex";
  const connection = { id: "cred-1", provider, secretId: "secret-1", userId: actor.userId };
  const row = { id: "secret-1", ciphertext: options.unreadable ?? ciphertext };
  const deleteMany = async () => ({ count: 1 });
  const tx = {
    userModelCredential: {
      findMany: async () => [connection],
      deleteMany,
      count: async () => 0,
      findFirst: async () => null,
    },
    userVoiceCredential: { count: async () => 0 },
    userModelRoleChoice: { deleteMany },
    spaceModelRoleChoice: { deleteMany },
    secret: { findMany: async () => [row], deleteMany },
    $queryRaw: async () => [{ bypass: null, key: null, login: "app" }],
    $executeRaw: async () => 0,
  };
  const begin = vi.fn(async (_input: Record<string, unknown>) => {
    throw new Error("stop here");
  });
  const deps = {
    secrets,
    prisma: {
      space: {
        findUnique: async () => null,
        findUniqueOrThrow: async () => ({ organization: { allowPersonalModels: true } }),
      },
      userModelCredential: { findFirst: async () => connection },
      secret: {
        findFirst: async () => row,
        findUnique: async () => (options.shared ? { id: row.id } : null),
      },
      $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
    },
    oauthLogins: { cancelProvider: async () => {}, begin },
  } as unknown as RouterDeps;
  return { client: createRouterClient(createRouter(deps), { context: { actor } }), begin };
}

it("ends a disconnected sign-in at the provider", async () => {
  const { client } = await api(planSignIn);
  await expect(client.models.disconnect({ provider: "openai-chatgpt" })).resolves.toEqual({
    ok: true,
  });
  expect(revocations).toEqual([
    "token=refresh-fake&token_type_hint=refresh_token&client_id=app-fake",
  ]);
});

it("still disconnects, and says so, when the provider does not confirm", async () => {
  revokeStatus = 400;
  const { client } = await api(planSignIn);
  await expect(client.models.disconnect({ provider: "openai-chatgpt" })).resolves.toEqual({
    ok: true,
    signInLeftOpen: true,
  });
});

it("says so when the saved sign-in cannot be read", async () => {
  const other = new EncryptedSecretStore("another-test-only-key");
  const context = { ...actor, operationId: "test", traceId: "test", signal: AbortSignal.any([]) };
  const sealed = await other.put(
    serializeModelSecret({ kind: "oauth", credential: planSignIn }),
    context,
    { recordId: "secret-1" },
  );
  for (const unreadable of ["not-a-secret", sealed.ciphertext]) {
    const { client } = await api(planSignIn, { unreadable });
    await expect(client.models.disconnect({ provider: "openai-chatgpt" })).resolves.toEqual({
      ok: true,
      signInLeftOpen: true,
    });
  }
  expect(revocations).toEqual([]);
});

it("leaves the current ChatGPT sign-in and one still in use alone", async () => {
  const current = await api(signedIn);
  await current.client.models.disconnect({ provider: "openai-codex" });
  const shared = await api(planSignIn, { shared: true });
  await shared.client.models.disconnect({ provider: "openai-chatgpt" });
  expect(revocations).toEqual([]);
});

it("signs a connection in again with the registration it already has", async () => {
  const { client, begin } = await api(planSignIn);
  await client.models
    .beginOAuth({ provider: "openai-chatgpt", credentialId: "cred-1", modelId: "gpt-6.2-sol" })
    .catch(() => undefined);
  expect(begin.mock.calls[0]?.[0]).toMatchObject({
    credentialId: "cred-1",
    modelPicked: true,
    signInAgain: { clientId: "app-fake", accountId: "account-fake" },
  });
});

it.each(["openai-codex", "openai-chatgpt"])(
  "keeps the person's choice distinct from the %s preset",
  async (provider) => {
    const { client, begin } = await api(planSignIn);
    for (const [modelId, modelPicked, expected] of [
      ["gpt-6.2-sol", undefined, false],
      ["gpt-6.2-sol", true, true],
      ["gpt-6-luna", undefined, true],
      ["gpt-6-luna", false, false],
    ] as const) {
      await client.models
        .beginOAuth({ provider, credentialId: null, modelId, modelPicked })
        .catch(() => undefined);
      expect(begin.mock.calls.at(-1)?.[0]).toMatchObject({ modelId, modelPicked: expected });
    }
  },
);

it("renews ChatGPT without rewriting a saved model the account no longer offers", async () => {
  const provider = "openai-chatgpt";
  const { deps, prisma, roles } = setupModelSettings({ credentialProvider: provider });
  const modelId = "gpt-5.3-codex-spark";
  const connection = {
    id: "credential-one",
    provider,
    label: "ChatGPT",
    userId: owner.userId,
    secretId: "secret-one",
    userPreferences: [{ modelId, thinkingLevel: "high" }],
  };
  const update = vi.fn(async () => ({ ...connection, secretId: "renewed" }));
  Object.assign(prisma.userModelCredential, {
    findFirst: async () => connection,
    update,
    count: async () => 0,
  });
  Object.assign(prisma.secret, {
    create: async () => ({ id: "renewed" }),
    deleteMany: async () => ({ count: 1 }),
  });
  Object.assign(prisma, {
    userVoiceCredential: { count: async () => 0 },
    $transaction: async (run: (tx: typeof prisma) => unknown) => run(prisma),
  });
  Object.assign(deps, { secrets });
  const catalog = {
    read: async () => [
      {
        slug: "gpt-6.2-sol",
        reasoningEfforts: ["low", "medium", "high"],
        contextWindow: 272000,
        supportsImages: false,
        supportsFastTier: true,
      },
    ],
  };
  // A stale client can show another preset when the saved choice left its list.
  for (const shown of [modelId, "gpt-6.2-sol"]) {
    const saved = await persistModelCredential(
      deps,
      owner,
      {
        provider,
        credentialId: connection.id,
        modelId: shown,
        modelPicked: true,
        plaintext: serializeModelSecret({ kind: "oauth", credential: planSignIn }),
      },
      catalog,
    );
    const result = signInResult(saved, shown);
    expect(result).toMatchObject({ modelId, signInModelUnavailable: true });
    expect(result.signInModelLabel).toBeUndefined();
  }
  expect(update).toHaveBeenCalledTimes(2);
  expect(prisma.userModelPreference.upsert).not.toHaveBeenCalled();
  expect(roles()).toEqual([]);
});
