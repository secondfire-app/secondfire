import { MODEL_UNPRICED_FOR_CREDITS_ERROR, SAVED_MODEL_UNAVAILABLE } from "@secondfire/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelTeamChatEngagementJudge } from "../../messaging/team-chat/team-chat-judge.js";
import { mainRole, withModelRoles } from "../../models/model-roles.test-support.js";
import {
  connectedModelSeesImages,
  pinnedModelCredentialError,
  UnavailableModelForAuthError,
  validateBotModelChange,
  validateConnectedModelChoice,
} from "../../models/model-selection.js";
import {
  isDynamicSubscriptionModel,
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "../../runtime/pi/models/secondfire-dynamic-catalog.js";
import {
  catalogProcess,
  claudeOpus6,
  createCryptoAuthority,
  grok5,
  makeFakePrismaAndSecrets,
} from "../../runtime/pi/models/secondfire-dynamic-catalog.test-support.js";
import { turnPilotChoice } from "../assembly/secondfire-turn-choice.js";
import { resolveModelKey } from "./run-model.js";

const authority = createCryptoAuthority();
const opus6 = ["anthropic", "claude-opus-6-0"] as const;
const actor = { userId: "user-1", spaceId: "space-1" };
const INSTALLATION_KEY = "fixture-installation-key";

/** Every test starts in a process that has not looked at npm yet. */
beforeEach(() => {
  const { store } = catalogProcess(authority, [
    { version: "1.12.0", anthropic: claudeOpus6, xai: grok5 },
  ]);
  useDynamicCatalogStoreForTests(store);
  vi.stubEnv("PI_DEFAULT_PROVIDER", "anthropic");
  vi.stubEnv("ANTHROPIC_API_KEY", INSTALLATION_KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetDynamicCatalogStoreForTests();
});

const offerings = () =>
  vi.stubEnv(
    "MODEL_CREDIT_OFFERINGS",
    JSON.stringify({
      defaultOfferingId: "opus-6",
      offerings: [{ id: "opus-6", connectionId: "conn-1", provider: opus6[0], modelId: opus6[1] }],
    }),
  );

function resolve(
  provider: string,
  modelId: string,
  options: Partial<Parameters<typeof makeFakePrismaAndSecrets>[0]> & {
    billing?: boolean;
    connected?: boolean;
    withoutSecretRow?: boolean;
  } = {},
) {
  const { prisma, secretStore } = makeFakePrismaAndSecrets({
    provider,
    secretKind: "oauth",
    ...options,
  });
  if (options.withoutSecretRow) vi.mocked(prisma.secret.findFirst).mockResolvedValue(null);
  return resolveModelKey(
    {
      prisma,
      secretStore,
      billingEnabled: options.billing ?? false,
      deploymentModelKey: INSTALLATION_KEY,
    } as unknown as Parameters<typeof resolveModelKey>[0],
    actor.userId,
    actor.spaceId,
    options.connected
      ? ({ id: "cred-1", provider, secretId: "secret-1", defaultModel: null } as never)
      : null,
    provider,
    modelId,
  );
}

/** The model requests one team chat judgement makes. */
async function judged(modelId: string, connected: boolean) {
  const run = vi.fn(async function* (_request: unknown) {
    yield { type: "done", text: '{"act":true}' };
  });
  const { prisma, secretStore } = makeFakePrismaAndSecrets({
    provider: "anthropic",
    secretKind: "api_key",
    hasPersonalCredential: connected,
    creditsMode: "credits",
  });
  Object.assign(prisma, {
    space: {
      findFirst: async () => ({ organization: { modelCredits: { mode: "credits" } } }),
      findUnique: async () => ({ organizationId: "org" }),
    },
    member: { findUnique: async () => ({ role: "owner" }) },
    billingAccount: { findUnique: async () => null },
    modelCreditAccount: { upsert: async () => ({ mode: "credits" }) },
  });
  withModelRoles(prisma, [mainRole(actor, "anthropic", modelId)]);
  await new ModelTeamChatEngagementJudge({
    prisma,
    runtime: { run } as never,
    secrets: secretStore as never,
    deploymentProvider: "anthropic",
    deploymentModel: "claude-sonnet-5-6",
    deploymentModelKey: INSTALLATION_KEY,
  }).decide({
    bot: {
      id: "bot",
      ...actor,
      name: "Fixture",
      modelProvider: null,
      modelId: null,
    },
    channelId: "channel",
    rules: "",
    messages: [],
  });
  return run.mock.calls.map(([request]) => request);
}

function saveBot(
  prisma: ReturnType<typeof makeFakePrismaAndSecrets>["prisma"],
  secretStore: ReturnType<typeof makeFakePrismaAndSecrets>["secretStore"],
  hostedProvider?: string,
) {
  return validateBotModelChange(
    {
      prisma,
      secretStore,
      hostedProvider,
      refreshExpiredCredential: () => {},
      defaultModel: async () => ({ provider: null, model: null }),
    },
    { ...actor, provider: opus6[0], model: opus6[1] },
  );
}

describe("the installation's key", () => {
  it.each([
    ["with credits", { billing: true, creditsMode: "credits" as const }],
    ["without credits", { billing: false }],
    ["when the person's saved key is gone", { connected: true, withoutSecretRow: true }],
  ])("never pays for a model from the automatic catalog %s", async (_case, options) => {
    await expect(resolve(...opus6, options)).rejects.toThrow(
      new UnavailableModelForAuthError(MODEL_UNPRICED_FOR_CREDITS_ERROR),
    );
  });

  it("never pays even when a credit offering names the model", async () => {
    offerings();
    await expect(resolve(...opus6, { billing: true, creditsMode: "credits" })).rejects.toThrow(
      new UnavailableModelForAuthError(MODEL_UNPRICED_FOR_CREDITS_ERROR),
    );
    const { prisma, secretStore } = makeFakePrismaAndSecrets({
      provider: "anthropic",
      secretKind: "oauth",
      hasPersonalCredential: false,
      creditsMode: "credits",
    });
    expect(
      await validateConnectedModelChoice(prisma, secretStore, actor, ...opus6, {
        hostedProvider: "anthropic",
      }),
    ).toBeDefined();
    expect(await saveBot(prisma, secretStore, "anthropic")).toEqual({
      ok: false,
      error: MODEL_UNPRICED_FOR_CREDITS_ERROR,
    });
  });

  it("still pays for a model the installed catalog describes", async () => {
    expect(await resolve("anthropic", "claude-opus-5-6")).toMatchObject({
      apiKey: INSTALLATION_KEY,
    });
  });

  it("never pays to judge a team chat with a model from the automatic catalog", async () => {
    const paidBy = (apiKey: string) => [{ model: { apiKey } }];
    expect(await judged("claude-opus-5-6", false)).toMatchObject(paidBy(INSTALLATION_KEY));
    expect(await judged(opus6[1], false)).toEqual([]);
    expect(await judged(opus6[1], true)).toMatchObject(paidBy("test-api-key-secret"));
  });

  it("finds a new model before judging a team chat on a personal connection", async () => {
    expect(await judged(opus6[1], true)).toHaveLength(1);
    expect(isDynamicSubscriptionModel(...opus6)).toBe(true);
  });
});

describe("a saved model that nothing describes any more", () => {
  it.each([
    ["anthropic", "claude-gone-6"],
    ["xai", "grok-gone-6"],
  ])("stops a %s subscription turn with a plain message", async (provider, modelId) => {
    await expect(resolve(provider, modelId, { connected: true })).rejects.toThrow(
      new UnavailableModelForAuthError(SAVED_MODEL_UNAVAILABLE),
    );
  });

  it("runs a described Grok model on the person's subscription", async () => {
    expect(await resolve("xai", "grok-5-0", { connected: true })).toMatchObject({
      ownCredential: true,
    });
  });

  it("says so for a pinned Claude model", () => {
    expect(
      pinnedModelCredentialError(
        { modelProvider: "anthropic", modelId: "claude-gone-6", thinkingLevel: null },
        { defaultModel: null },
      ),
    ).toBe(SAVED_MODEL_UNAVAILABLE);
  });

  it("stops a Claude API-key turn with the same message", async () => {
    await expect(
      resolve("anthropic", "claude-gone-6", { connected: true, secretKind: "api_key" }),
    ).rejects.toThrow(new UnavailableModelForAuthError(SAVED_MODEL_UNAVAILABLE));
  });

  it.each(["grok-4.7-latest", "grok-4.6-20260101", "grok-code-fast-1", "grok-3-mini-latest"])(
    "runs %s on a Grok API key without asking xAI for its list",
    async (modelId) => {
      const fetchList = vi.fn(async () => Response.json({ data: [{ id: "grok-other" }] }));
      vi.stubGlobal("fetch", fetchList);
      expect(
        await resolve("xai", modelId, { connected: true, secretKind: "api_key" }),
      ).toMatchObject({ ownCredential: true });
      expect(fetchList).not.toHaveBeenCalled();
    },
  );
});

it("finds a pinned new model before the turn checks its connection", async () => {
  const choice = { modelProvider: opus6[0], modelId: opus6[1], thinkingLevel: null };
  await turnPilotChoice(
    { deps: { prisma: {} }, run: actor } as never,
    { saved: {}, records: { modelChoice: choice, overrideCredential: {} } } as never,
    undefined,
  );
  expect(pinnedModelCredentialError(choice, { defaultModel: null })).toBeUndefined();
});

it("finds a new model before saving it on a bot", async () => {
  const { prisma, secretStore } = makeFakePrismaAndSecrets({
    provider: "anthropic",
    secretKind: "oauth",
  });
  expect(await saveBot(prisma, secretStore)).toMatchObject({ ok: true, model: opus6[1] });
});

it("finds a new model before saying whether it sees images", async () => {
  const { prisma, secretStore } = makeFakePrismaAndSecrets({
    provider: "anthropic",
    secretKind: "oauth",
  });
  expect(await connectedModelSeesImages({ prisma, secretStore }, "user-1", ...opus6, null)).toBe(
    true,
  );
});
