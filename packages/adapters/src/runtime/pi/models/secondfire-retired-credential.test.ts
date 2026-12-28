import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { afterEach, expect, it, vi } from "vitest";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import { RetiredModelCredentialError } from "./pi-oauth.js";

afterEach(() => vi.unstubAllEnvs());

/** A person's subscription whose next refresh finds that the sign-in was withdrawn. */
const subscription = (provider: string, id: string): AgentRunRequest["model"] => ({
  provider,
  id,
  billing: "subscription",
  oauth: {
    credential: { type: "oauth", access: "example-token", refresh: "example-refresh", expires: 0 },
    refresh: async () => {
      throw new RetiredModelCredentialError("Sign in again");
    },
  },
});

it.each([
  ["anthropic", "claude-sonnet-4-6", "ANTHROPIC_API_KEY"],
  ["xai", "grok-4.5", "XAI_API_KEY"],
  ["github-copilot", "gpt-5.4", "COPILOT_GITHUB_TOKEN"],
])("a withdrawn %s sign-in never turns into the installation's key", async (provider, id, name) => {
  vi.stubEnv(name, "sk-example-installation");
  const { models, credentials } = resolveRuntimeModel(subscription(provider, id));
  // Side by side, then once more after both have failed.
  for (const calls of [2, 1]) {
    const attempts = Array.from({ length: calls }, () => models.getAuth(provider));
    for (const attempt of await Promise.allSettled(attempts))
      expect(attempt).toMatchObject({
        status: "rejected",
        reason: { cause: expect.any(RetiredModelCredentialError) },
      });
  }
  expect(credentials?.accessToken).toBeUndefined();
});
