import { normalizeRunError } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  allowedModelProviderCatalog,
  assertModelProviderAllowed,
  ModelProviderNotAllowedError,
  modelProviderPolicy,
} from "./model-provider-policy.js";
import { buildModelConnectPlaintext } from "./models/model-connect.js";
import { serializeModelSecret } from "./models/model-secret.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";
import { PiOAuthLogins, resolveModelAuth } from "./runtime/pi/models/pi-oauth.js";

const message =
  "This provider or connection type is not allowed. Connect an allowed provider in Settings.";
const credential = {
  type: "oauth" as const,
  access: "invented-access",
  refresh: "invented-refresh",
  expires: 1,
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("model provider policy", () => {
  it("combines the deployment list with Koala's connection kinds and keeps the subscription refusal", () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:oauth");
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
    expect(() => assertModelProviderAllowed("openai-codex", "oauth")).not.toThrow();
    expect(() => assertModelProviderAllowed("xai", "oauth")).toThrow(ModelProviderNotAllowedError);
    expect(() => assertModelProviderAllowed("xai", "oauth")).toThrow(message);
    expect(() => assertModelProviderAllowed("openai-codex", "api-key")).toThrow(message);
    const catalog = allowedModelProviderCatalog([
      {
        provider: "xai",
        id: "invented-decision",
        auth: "oauth" as const,
        label: "Invented",
        billing: "Invented",
      },
    ]);
    expect(catalog).toEqual([]);
  });

  it("offers only the three Koala subscriptions, without API-key fallbacks", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,anthropic:oauth,xai:oauth");
    const catalog = allowedModelProviderCatalog(listPiCatalog());
    expect([...new Set(catalog.map((model) => model.provider))].sort()).toEqual([
      "anthropic",
      "openai-codex",
      "xai",
    ]);
    expect(catalog.every((model) => model.auth === "oauth" && Boolean(model.signIn))).toBe(true);
    const logins = new PiOAuthLogins();
    const actor = { userId: "fixture-user", spaceId: "fixture-space" };
    const login = await logins.begin({
      ...actor,
      provider: "anthropic",
      codePage: true,
      persist: async () => ({}),
    });
    try {
      expect(login.mode).toBe("auth-url");
      expect(new URL(login.verificationUri).origin).toBe("https://claude.ai");
    } finally {
      await logins.cancel(login.loginId, actor);
    }
    await expect(
      logins.begin({ ...actor, provider: "github-copilot", persist: async () => ({}) }),
    ).rejects.toThrow(message);
    for (const provider of ["openai-codex", "anthropic", "xai"]) {
      expect(() => buildModelConnectPlaintext({ provider, apiKey: "invented-key" })).toThrow(
        message,
      );
    }
  });

  it.each(["anthropic", "xai", "openai-codex", "openai-compatible"])(
    "rejects new %s API keys before verifying or saving",
    (provider) => {
      vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:oauth");
      expect(() =>
        buildModelConnectPlaintext({
          provider,
          apiKey: "invented-api-key",
          modelId: "fixture",
          baseUrl: "https://models.example.test/v1",
        }),
      ).toThrow(message);
    },
  );

  it("allows settings-only edits for an allowed subscription, but refuses replacing it with a key", () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
    const stored = serializeModelSecret({ kind: "oauth", credential });
    expect(
      JSON.parse(buildModelConnectPlaintext({ provider: "xai", maxTokens: 1000 }, stored)),
    ).toMatchObject({ kind: "oauth", maxTokens: 1000 });
    expect(() =>
      buildModelConnectPlaintext({ provider: "xai", apiKey: "invented-new-key" }, stored),
    ).toThrow(message);
  });

  it.each(["github-copilot", "xai"])(
    "rejects disabled subscription %s before beginning OAuth",
    async (provider) => {
      vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:api-key");
      const login = vi.fn(async () => {
        throw new Error("unexpected login");
      });
      await expect(
        new PiOAuthLogins(login).begin({
          userId: "u",
          spaceId: "s",
          provider,
          persist: async () => ({}),
        }),
      ).rejects.toThrow(message);
      expect(login).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["anthropic", "invented-api-key"],
    ["xai", "invented-api-key"],
    ["github-copilot", serializeModelSecret({ kind: "oauth", credential })],
    [
      "openai-compatible",
      serializeModelSecret({
        kind: "openai_compatible",
        baseUrl: "https://models.example.test/v1",
      }),
    ],
  ])(
    "blocks stored %s credentials without refresh or deletion and offers connection recovery",
    async (provider, plaintext) => {
      vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,xai:oauth");
      const refresh = vi.fn();
      const persist = vi.fn();
      const retire = vi.fn();
      const failure = await resolveModelAuth(plaintext, provider, {
        oauth: { refresh, toAuth: vi.fn() } as never,
        persist,
        retire,
      }).catch((error: unknown) => error);
      expect(failure).toMatchObject({ message });
      expect(normalizeRunError((failure as Error).message)).toMatchObject({
        summary: message,
        recovery: "connection",
      });
      expect(refresh).not.toHaveBeenCalled();
      expect(persist).not.toHaveBeenCalled();
      expect(retire).not.toHaveBeenCalled();
    },
  );
});

it("reuses the parsed policy until the configured value changes", () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "google:api-key");
  const policy = modelProviderPolicy();
  expect(modelProviderPolicy()).toBe(policy);
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:oauth");
  expect(modelProviderPolicy()).toEqual(new Set(["xai:oauth"]));
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "invalid-provider:api-key");
  expect(() => modelProviderPolicy()).toThrow('entry "invalid-provider:api-key"');
  expect(() => modelProviderPolicy()).toThrow('entry "invalid-provider:api-key"');
});

it("lists only exact bundled alternatives for the configured subscriptions", async () => {
  const { koalaAllowedModels, koalaModelFailureMessage } = await import(
    "./model-provider-policy.js"
  );
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,anthropic:oauth,xai:oauth");
  vi.stubEnv("KOALA_MODEL_IDS", "");
  const catalog = koalaAllowedModels();
  expect(new Set(catalog.map((entry) => entry.provider))).toEqual(
    new Set(["openai-codex", "anthropic", "xai"]),
  );
  expect(catalog).toContainEqual(
    expect.objectContaining({ provider: "openai-codex", id: "gpt-6-astra" }),
  );
  expect(catalog).toContainEqual(
    expect.objectContaining({ provider: "anthropic", id: "claude-opus-5" }),
  );
  const id = catalog.find((entry) => entry.provider === "anthropic")!.id;
  vi.stubEnv("KOALA_MODEL_IDS", ` ${id}, only-in-a-remote-catalog `);
  expect(koalaAllowedModels().map((entry) => entry.id)).toEqual([id]);
  const message = koalaModelFailureMessage("anthropic", "previous-model", "Abbonamento scaduto.");
  expect(message).toContain("anthropic/previous-model");
  expect(message).toContain("Abbonamento scaduto.");
  expect(message).toContain(`Modelli ammessi: anthropic/${id}.`);
  expect(message).not.toContain("only-in-a-remote-catalog");
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
  expect(koalaAllowedModels()).toEqual([]);
});
