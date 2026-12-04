import { ModelConnectInputSchema, UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDeploymentModel } from "./models/deployment-model.js";
import { buildModelConnectPlaintext, modelCredentialDto } from "./models/model-connect.js";
import { modelProviderDefinition } from "./models/model-provider-registry.js";
import { serializeModelSecret } from "./models/model-secret.js";
import { PiRuntimeCredentialStore } from "./runtime/pi/models/pi-credentials.js";
import {
  listPiCatalog,
  probeCatalogProviderModels,
  verifyCatalogProviderApiKey,
} from "./runtime/pi/models/pi-models.js";
import {
  loadProviderOAuth,
  RetiredModelCredentialError,
  resolveModelAuth,
} from "./runtime/pi/models/pi-oauth.js";
import {
  createOpenAiCompatibleFetch,
  probeOpenAiCompatibleModels,
  verifyOpenAiCompatibleApiKey,
} from "./runtime/pi/models/pi-openai-compatible-provider.js";
import { modelsForRequest } from "./runtime/pi/pi-runtime-models.js";
import { resolveVoiceKey } from "./voice/voice-model-connection.js";

const credential = {
  type: "oauth" as const,
  access: "invented-token",
  refresh: "invented-refresh",
  expires: Date.now() + 3600000,
};
describe("Claude subscription credential boundaries", () => {
  afterEach(() => vi.unstubAllEnvs());
  const token = "sk-ant-oat-invented-test-only";
  it("rejects subscription tokens before saving a key or reusing a saved key", () => {
    expect(() => buildModelConnectPlaintext({ provider: "anthropic", apiKey: token })).toThrow(
      UNAVAILABLE_SUBSCRIPTION_MESSAGE,
    );
    expect(() => buildModelConnectPlaintext({ provider: "anthropic" }, token)).toThrow(
      UNAVAILABLE_SUBSCRIPTION_MESSAGE,
    );
  });
  it.each(["raw", "serialized"])(
    "rejects a saved %s API key containing a subscription token",
    async (format) => {
      const plaintext =
        format === "raw" ? token : serializeModelSecret({ kind: "api_key", key: token });
      await expect(resolveModelAuth(plaintext, "anthropic")).rejects.toThrow(
        UNAVAILABLE_SUBSCRIPTION_MESSAGE,
      );
      expect(
        modelCredentialDto({ id: "old", provider: "anthropic", label: "Old" }, plaintext),
      ).toMatchObject({ reconnectRequired: true });
      expect(
        () => new PiRuntimeCredentialStore("anthropic", { type: "api_key", key: token }),
      ).toThrow(new RetiredModelCredentialError(UNAVAILABLE_SUBSCRIPTION_MESSAGE));
    },
  );
  it.each(["ANTHROPIC_API_KEY", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"])(
    "rejects subscription material in %s without quoting it",
    (key) => {
      expect(() =>
        resolveDeploymentModel({ PI_DEFAULT_PROVIDER: "anthropic", [key]: token }),
      ).toThrow(new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE));
    },
  );
  it("guards direct runtime API keys before any provider call", () => {
    expect(() =>
      modelsForRequest(
        { model: { provider: "anthropic", id: "claude-sonnet-5", apiKey: token } },
        "anthropic",
      ),
    ).toThrow(new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE));
  });
  it.each(["ANTHROPIC_API_KEY", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"])(
    "guards runtime environment %s",
    (key) => {
      vi.stubEnv(key, token);
      expect(() =>
        modelsForRequest({ model: { provider: "anthropic", id: "claude-sonnet-5" } }, "anthropic"),
      ).toThrow(new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE));
    },
  );
  it("rejects subscription tokens at the API boundary and in custom headers", async () => {
    expect(
      ModelConnectInputSchema.safeParse({ provider: "anthropic", apiKey: token }).success,
    ).toBe(false);
    const custom = {
      provider: "openai-compatible",
      modelId: "claude",
      baseUrl: "https://proxy.example.test/v1",
      headers: { "x-api-key": token },
    };
    expect(ModelConnectInputSchema.safeParse(custom).success).toBe(false);
    expect(() => buildModelConnectPlaintext(custom)).toThrow(
      new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE),
    );
    await expect(
      resolveModelAuth(
        serializeModelSecret({
          kind: "openai_compatible",
          baseUrl: custom.baseUrl,
          headers: custom.headers,
        }),
        custom.provider,
      ),
    ).rejects.toThrow(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
  });
  it("offers Claude sign-in through the subscription catalog", () => {
    const anthropic = listPiCatalog().filter((entry) => entry.provider === "anthropic");
    expect(anthropic.length).toBeGreaterThan(0);
    for (const entry of anthropic) {
      expect(entry.auth).toBe("both");
      expect(entry.signIn).toBe("auth-url");
    }
    expect(modelProviderDefinition("anthropic")?.signIn?.mode).toBe("auth-url");
    expect(loadProviderOAuth("anthropic")).toBeDefined();
  });
  it.each([0, Date.now() + 3600000])(
    "refreshes an expired subscription and preserves a valid token (expires=%s)",
    async (expires) => {
      const refreshed = { ...credential, access: "refreshed-test-token" };
      const oauth = {
        refresh: vi.fn(async () => refreshed),
        toAuth: vi.fn(async (value) => ({ apiKey: value.access })),
      };
      const persist = vi.fn();
      const resolved = await resolveModelAuth(
        serializeModelSecret({ kind: "oauth", credential: { ...credential, expires } }),
        "anthropic",
        { oauth, persist },
      );
      expect(resolved.apiKey).toBe(expires === 0 ? refreshed.access : credential.access);
      expect(persist).toHaveBeenCalledTimes(expires === 0 ? 1 : 0);
      const store = new PiRuntimeCredentialStore("anthropic", credential);
      expect(await store.read("anthropic")).toEqual(credential);
    },
  );
  it("keeps API keys and marks only explicitly retired subscriptions for reconnection", async () => {
    await expect(resolveModelAuth("invented-api-key", "anthropic")).resolves.toMatchObject({
      apiKey: "invented-api-key",
    });
    const dto = modelCredentialDto(
      { id: "old", provider: "anthropic", label: "Old connection" },
      serializeModelSecret({ kind: "oauth", reconnectRequired: true }),
    );
    expect(dto).toMatchObject({ id: "old", authKind: "oauth", reconnectRequired: true });
  });
});

describe("Claude subscription tokens never leave through API-key and proxy requests", () => {
  const token = "sk-ant-oat-invented-test-only";
  const fixed = new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
  const fetchSpy = () =>
    vi.fn<typeof globalThis.fetch>(async () => Response.json({ data: [{ id: "m" }] }));
  async function refusal(run: () => Promise<unknown>): Promise<Error> {
    const error = await run().then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toEqual(fixed);
    expect(String((error as Error).message)).not.toContain(token);
    return error as Error;
  }

  it.each([
    ["the API key", { apiKey: token }],
    ["the API key inside other text", { apiKey: `Bearer ${token}` }],
    ["a custom header", { headers: { "x-api-key": token } }],
    ["the Anthropic Messages key", { apiKey: token, apiProtocol: "anthropic-messages" as const }],
  ])("the models probe sends nothing when %s carries one", async (_label, extra) => {
    const fetchImpl = fetchSpy();
    await refusal(() =>
      probeOpenAiCompatibleModels(
        { baseUrl: "https://api.anthropic.com/v1", ...extra },
        fetchImpl,
        undefined,
        { allowPublic: true },
      ),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("the catalog probe and its key check send nothing", async () => {
    const fetchImpl = fetchSpy();
    await refusal(() =>
      probeCatalogProviderModels({ provider: "openrouter", apiKey: token }, fetchImpl),
    );
    await refusal(() =>
      verifyCatalogProviderApiKey({ provider: "google", apiKey: token }, fetchImpl),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("the Ollama key check sends nothing", async () => {
    const fetchImpl = fetchSpy();
    await refusal(() =>
      verifyOpenAiCompatibleApiKey({ baseUrl: "https://ollama.com/v1", apiKey: token }, fetchImpl),
    );
    await refusal(() =>
      verifyOpenAiCompatibleApiKey(
        { baseUrl: "https://ollama.com/v1", apiKey: "invented-key", headers: { "x-k": token } },
        fetchImpl,
      ),
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["request header", undefined, { headers: { authorization: `Bearer ${token}` } }],
    ["Request object header", undefined, undefined],
    ["connection header", { "x-api-key": token }, undefined],
  ])("the guarded model fetch refuses a token in a %s", async (label, custom, init) => {
    const fetchImpl = fetchSpy();
    const guarded = createOpenAiCompatibleFetch(fetchImpl, undefined, {
      allowPublic: true,
      headers: custom,
    });
    const input =
      label === "Request object header"
        ? new Request("https://proxy.example.test/v1/chat/completions", {
            headers: { "x-api-key": token },
          })
        : "https://proxy.example.test/v1/chat/completions";
    await refusal(() => guarded(input, init));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["a pasted voice key", "xai", token],
    [
      "a self-hosted voice server key",
      "openai-compatible",
      JSON.stringify({ baseUrl: "http://127.0.0.1:8880/v1", apiKey: token }),
    ],
  ])("voice refuses %s before any provider call", async (_label, provider, plaintext) => {
    const prisma = { userModelCredential: { findMany: vi.fn() } };
    await refusal(() =>
      resolveVoiceKey(
        { prisma, secretStore: { load: vi.fn() } } as never,
        { userId: "u", spaceId: "s" },
        provider,
        plaintext,
      ),
    );
    expect(prisma.userModelCredential.findMany).not.toHaveBeenCalled();
  });
});
