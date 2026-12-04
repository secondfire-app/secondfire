import { normalizeRunError } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedModelProviderCatalog, modelProviderPolicy } from "./model-provider-policy.js";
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
  it("offers the upstream subscription and API-key providers when unrestricted", () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", undefined);
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,anthropic:oauth,xai:oauth");
    const catalog = allowedModelProviderCatalog(listPiCatalog());
    for (const provider of ["openai-codex", "anthropic", "xai", "github-copilot"]) {
      expect(catalog.some((model) => model.provider === provider && Boolean(model.signIn))).toBe(
        true,
      );
    }
    for (const provider of ["openai", "anthropic", "xai", "google"]) {
      expect(catalog.some((model) => model.provider === provider && model.auth !== "oauth")).toBe(
        true,
      );
    }
  });

  it.each(["anthropic", "xai", "google", "openai-compatible"])(
    "rejects new %s API keys before verifying or saving",
    (provider) => {
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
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

  it("uses the same provider rule for a subscription and a key", () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "xai");
    const stored = serializeModelSecret({ kind: "oauth", credential });
    expect(
      JSON.parse(buildModelConnectPlaintext({ provider: "xai", maxTokens: 1000 }, stored)),
    ).toMatchObject({ kind: "oauth", maxTokens: 1000 });
    expect(
      JSON.parse(
        buildModelConnectPlaintext({ provider: "xai", apiKey: "invented-new-key" }, stored),
      ),
    ).toMatchObject({ kind: "api_key" });
  });

  it.each(["github-copilot", "xai"])(
    "rejects disabled subscription %s before beginning OAuth",
    async (provider) => {
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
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
      vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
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

it("tracks the original allowlist and allows both methods for each provider", () => {
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "google");
  expect(modelProviderPolicy()).toEqual(new Set(["google:oauth", "google:api-key"]));
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "xai");
  expect(modelProviderPolicy()).toEqual(new Set(["xai:oauth", "xai:api-key"]));
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "");
  expect(modelProviderPolicy()).toBeUndefined();
});

it("suggests catalog models for the configured providers", async () => {
  const { koalaAllowedModels, koalaModelFailureMessage } = await import(
    "./model-provider-policy.js"
  );
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex,anthropic,xai");
  const catalog = koalaAllowedModels();
  expect(new Set(catalog.map((entry) => entry.provider))).toEqual(
    new Set(["openai-codex", "anthropic", "xai"]),
  );
  const id = catalog.find((entry) => entry.provider === "anthropic")!.id;
  const message = koalaModelFailureMessage("anthropic", "previous-model", "Abbonamento scaduto.");
  expect(message).toContain("anthropic/previous-model");
  expect(message).toContain("Abbonamento scaduto.");
  expect(message).toContain("anthropic/" + id);
});
