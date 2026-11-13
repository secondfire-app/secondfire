import { ModelConnectInputSchema, UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDeploymentModel } from "./deployment-model.js";
import { buildModelConnectPlaintext, modelCredentialDto } from "./model-connect.js";
import { serializeModelSecret } from "./model-secret.js";
import { PiRuntimeCredentialStore } from "./pi-credentials.js";
import {
  loadProviderOAuth,
  PiOAuthLogins,
  RetiredModelCredentialError,
  resolveModelAuth,
  SUBSCRIPTION_SIGN_IN_PROVIDERS,
} from "./pi-oauth.js";
import { modelsForRequest } from "./pi-runtime-models.js";

const credential = {
  type: "oauth" as const,
  access: "invented-token",
  refresh: "invented-refresh",
  expires: Date.now() + 3600000,
};
describe("Claude subscriptions disabled", () => {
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
  it("offers no login, including direct calls", async () => {
    const login = vi.fn();
    expect(SUBSCRIPTION_SIGN_IN_PROVIDERS.anthropic).toBeUndefined();
    expect(loadProviderOAuth("anthropic")).toBeUndefined();
    await expect(
      new PiOAuthLogins(login).begin({ userId: "u", spaceId: "s", provider: "anthropic" }),
    ).rejects.toThrow();
    expect(login).not.toHaveBeenCalled();
  });
  it.each([0, Date.now() + 3600000])(
    "never refreshes or uses a saved token expiring at %s",
    async (expires) => {
      const oauth = { refresh: vi.fn(), toAuth: vi.fn() };
      await expect(
        resolveModelAuth(
          serializeModelSecret({ kind: "oauth", credential: { ...credential, expires } }),
          "anthropic",
          { oauth },
        ),
      ).rejects.toThrow(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
      expect(oauth.refresh).not.toHaveBeenCalled();
      expect(oauth.toAuth).not.toHaveBeenCalled();
      expect(() => new PiRuntimeCredentialStore("anthropic", credential)).toThrow(
        UNAVAILABLE_SUBSCRIPTION_MESSAGE,
      );
    },
  );
  it("keeps API keys and lists the legacy connection for removal", async () => {
    await expect(resolveModelAuth("invented-api-key", "anthropic")).resolves.toMatchObject({
      apiKey: "invented-api-key",
    });
    expect(
      modelCredentialDto(
        { id: "old", provider: "anthropic", label: "Old connection" },
        serializeModelSecret({ kind: "oauth", credential }),
      ),
    ).toMatchObject({ id: "old", authKind: "oauth", reconnectRequired: true });
    expect(Object.keys(SUBSCRIPTION_SIGN_IN_PROVIDERS)).toEqual([
      "openai-codex",
      "github-copilot",
      "xai",
    ]);
  });
});
