import { UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { modelCredentialDto } from "./model-connect.js";
import { serializeModelSecret } from "./model-secret.js";
import { PiRuntimeCredentialStore } from "./pi-credentials.js";
import {
  loadProviderOAuth,
  PiOAuthLogins,
  resolveModelAuth,
  SUBSCRIPTION_SIGN_IN_PROVIDERS,
} from "./pi-oauth.js";

const credential = {
  type: "oauth" as const,
  access: "invented-token",
  refresh: "invented-refresh",
  expires: Date.now() + 3600000,
};
describe("Claude subscriptions disabled", () => {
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
