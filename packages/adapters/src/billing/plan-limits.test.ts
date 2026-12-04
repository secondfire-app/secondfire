import type { OAuthCredential } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import { serializeModelSecret } from "../models/model-secret.js";
import {
  PLAN_LIMIT_PROVIDERS,
  PlanLimitsReader,
  parseChatGptPlanLimits,
  parseClaudePlanLimits,
  readMemberPlanLimits,
} from "./plan-limits.js";

const NOW = Date.parse("2026-11-10T12:00:00Z");

function credential(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    type: "oauth",
    access: "access-token",
    refresh: "refresh-token",
    expires: NOW + 3_600_000,
    ...overrides,
  } as OAuthCredential;
}

const claudeBody = {
  five_hour: { utilization: 42, resets_at: "2026-11-10T15:00:00Z" },
  seven_day: { utilization: 12.5, resets_at: "2026-11-14T00:00:00Z" },
  seven_day_opus: { utilization: 90, resets_at: "2026-11-14T00:00:00Z" },
};

const chatGptBody = {
  rate_limit: {
    primary_window: { used_percent: 42, limit_window_seconds: 18_000 },
    secondary_window: { used_percent: 12.5, limit_window_seconds: 604_800 },
  },
};
const chatGptCredential = () => credential({ accountId: "acct-1" } as Partial<OAuthCredential>);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe("parseClaudePlanLimits", () => {
  it("reads the shared session and weekly windows and skips per-model ones", () => {
    expect(parseClaudePlanLimits(claudeBody)).toEqual([
      { period: "session", usedPercent: 42, resetsAt: "2026-11-10T15:00:00.000Z" },
      { period: "week", usedPercent: 12.5, resetsAt: "2026-11-14T00:00:00.000Z" },
    ]);
  });

  it("leaves out a window the plan does not have", () => {
    expect(
      parseClaudePlanLimits({ five_hour: { utilization: 3, resets_at: null }, seven_day: null }),
    ).toEqual([{ period: "session", usedPercent: 3, resetsAt: null }]);
  });
});

describe("parseChatGptPlanLimits", () => {
  it("names each window by its length", () => {
    expect(
      parseChatGptPlanLimits({
        rate_limit: {
          primary_window: {
            used_percent: 7,
            limit_window_seconds: 18_000,
            reset_at: 1_794_326_400,
          },
          secondary_window: { used_percent: 120, limit_window_seconds: 604_800, reset_at: null },
        },
      }),
    ).toEqual([
      { period: "session", usedPercent: 7, resetsAt: "2026-11-10T16:00:00.000Z" },
      { period: "week", usedPercent: 100, resetsAt: null },
    ]);
  });

  it("rejects a body without rate limits", () => {
    expect(() => parseChatGptPlanLimits({})).toThrow();
  });
});

describe("PlanLimitsReader", () => {
  it("reuses a recent reading instead of asking the provider again", async () => {
    let now = NOW;
    const fetchImpl = vi.fn(async () => json(chatGptBody));
    const reader = new PlanLimitsReader(fetchImpl as typeof fetch, () => now);
    await reader.read("k", "openai-codex", chatGptCredential());
    now += 30_000;
    const again = await reader.read("k", "openai-codex", chatGptCredential());
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(again?.[0]?.usedPercent).toBe(42);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://chatgpt.com/backend-api/wham/usage");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer access-token");
  });

  it("keeps the last good reading when a later read fails", async () => {
    let now = NOW;
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(chatGptBody))
      .mockResolvedValueOnce(json({ error: "nope" }, 500));
    const reader = new PlanLimitsReader(fetchImpl as typeof fetch, () => now);
    await reader.read("k", "openai-codex", chatGptCredential());
    now += 120_000;
    expect(await reader.read("k", "openai-codex", chatGptCredential())).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reads nothing for a provider without an allowance or an expired token", async () => {
    const fetchImpl = vi.fn();
    const reader = new PlanLimitsReader(fetchImpl as typeof fetch, () => NOW);
    expect(await reader.read("a", "openrouter", credential())).toBeNull();
    expect(await reader.read("b", "openai-codex", credential({ expires: NOW - 1 }))).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("needs the ChatGPT account the sign-in belongs to", async () => {
    const fetchImpl = vi.fn(async () =>
      json({
        rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18_000 } },
      }),
    );
    const reader = new PlanLimitsReader(fetchImpl as typeof fetch, () => NOW);
    expect(await reader.read("a", "openai-codex", credential())).toBeNull();
    const signedIn = credential({ accountId: "acct-1" } as Partial<OAuthCredential>);
    expect(await reader.read("b", "openai-codex", signedIn)).toEqual([
      { period: "session", usedPercent: 5, resetsAt: null },
    ]);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["chatgpt-account-id"]).toBe("acct-1");
  });
});

describe("readMemberPlanLimits", () => {
  it("never reads a sign-in to a provider the allowlist leaves out", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
    try {
      const findMany = vi.fn(async () => []);
      const reader = new PlanLimitsReader((async () => json(claudeBody)) as typeof fetch);
      await readMemberPlanLimits(
        { userModelCredential: { findMany }, secret: { findMany: vi.fn() } } as never,
        { load: vi.fn() },
        "u1",
        reader,
        () => undefined,
      );
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "u1", provider: { in: ["openai-codex"] } },
        }),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("lists subscription sign-ins and skips API keys and connections to reconnect", async () => {
    const rows = [
      { id: "c1", provider: "openai-codex", label: "me@example.com", secretId: "s1" },
      { id: "c2", provider: "openai-codex", label: "OpenAI key", secretId: "s2" },
      { id: "c3", provider: "openai-codex", label: "ChatGPT", secretId: "s3" },
    ];
    const plaintext: Record<string, string> = {
      s1: serializeModelSecret({ kind: "oauth", credential: chatGptCredential() }),
      s2: serializeModelSecret({ kind: "api_key", key: "sk-test" }),
      s3: serializeModelSecret({ kind: "oauth", reconnectRequired: true }),
    };
    const prisma = {
      userModelCredential: { findMany: vi.fn(async () => rows) },
      secret: {
        findMany: vi.fn(async () =>
          rows.map((row) => ({ id: row.secretId, ciphertext: row.secretId })),
        ),
      },
    };
    const reader = new PlanLimitsReader((async () => json(chatGptBody)) as typeof fetch, () => NOW);
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const plans = await readMemberPlanLimits(
      prisma as never,
      { load: async (ciphertext: string) => plaintext[ciphertext]! },
      "u1",
      reader,
      vi.fn(),
    );
    vi.restoreAllMocks();
    expect(plans).toEqual([
      {
        credentialId: "c1",
        name: "ChatGPT",
        label: "me@example.com",
        windows: parseChatGptPlanLimits(chatGptBody),
      },
    ]);
  });

  it("starts a refresh for an expired sign-in", async () => {
    const rows = [{ id: "c1", provider: "openai-codex", label: "ChatGPT", secretId: "s1" }];
    const prisma = {
      userModelCredential: { findMany: vi.fn(async () => rows) },
      secret: { findMany: vi.fn(async () => [{ id: "s1", ciphertext: "x" }]) },
    };
    const expired = serializeModelSecret({
      kind: "oauth",
      credential: credential({ expires: 1 }),
    });
    const onExpired = vi.fn();
    const plans = await readMemberPlanLimits(
      prisma as never,
      { load: async () => expired },
      "u1",
      new PlanLimitsReader(vi.fn() as never),
      onExpired,
    );
    expect(plans).toEqual([]);
    expect(onExpired).toHaveBeenCalledWith("s1", "openai-codex");
  });
});

it.each([1, NOW + 3_600_000])(
  "never reads or refreshes a saved Claude subscription (%s)",
  async (expires) => {
    const fetchImpl = vi.fn();
    const reader = new PlanLimitsReader(fetchImpl as typeof fetch, () => NOW);
    expect(PLAN_LIMIT_PROVIDERS).not.toContain("anthropic");
    expect(await reader.read("legacy", "anthropic", credential({ expires }))).toBeNull();
    const load = vi.fn(async () =>
      serializeModelSecret({ kind: "oauth", credential: credential({ expires }) }),
    );
    const onExpired = vi.fn();
    const prisma = {
      userModelCredential: {
        findMany: vi.fn(async () => [
          { id: "old", provider: "anthropic", label: "Old Claude", secretId: "s" },
        ]),
      },
      secret: { findMany: vi.fn(async () => [{ id: "s", ciphertext: "invented" }]) },
    };
    expect(await readMemberPlanLimits(prisma as never, { load }, "u", reader, onExpired)).toEqual(
      [],
    );
    expect(load).not.toHaveBeenCalled();
    expect(onExpired).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  },
);

it.each([1, NOW + 3600000])(
  "does not read limits or schedule refresh for disabled subscriptions (%s)",
  async (expires) => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "xai");
    try {
      const fetch = vi.fn(async () => json(chatGptBody));
      const reader = new PlanLimitsReader(fetch, () => NOW);
      expect(await reader.read("key", "openai-codex", chatGptCredential())).toBeNull();
      const load = vi.fn(async () =>
        serializeModelSecret({ kind: "oauth", credential: credential({ expires }) }),
      );
      const onExpiredToken = vi.fn();
      expect(
        await readMemberPlanLimits(
          {
            userModelCredential: {
              findMany: async () => [
                { id: "c", provider: "openai-codex", label: "ChatGPT", secretId: "s" },
              ],
            },
            secret: { findMany: async () => [{ id: "s", ciphertext: "invented" }] },
          } as never,
          { load },
          "u",
          reader,
          onExpiredToken,
        ),
      ).toEqual([]);
      expect(load).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(onExpiredToken).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  },
);
