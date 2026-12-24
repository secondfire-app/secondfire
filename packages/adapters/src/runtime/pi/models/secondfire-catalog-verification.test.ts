import { readFileSync } from "node:fs";
import { normalizeContext } from "@earendil-works/pi-ai";

import { afterEach, describe, expect, it } from "vitest";
import { modelAcceptsImageInput } from "../../../models/model-vision.js";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import {
  INSTALLED_PI_AI_VERSION,
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "./secondfire-dynamic-catalog.js";
import {
  catalogProcess,
  claudeOpus6,
  createCryptoAuthority,
  NOW_MS,
  PUBLISHED_48H_AGO,
  validAnthropicCard,
} from "./secondfire-dynamic-catalog.test-support.js";

const authority = createCryptoAuthority();
const opus6 = ["anthropic", "claude-opus-6-0"] as const;

afterEach(() => {
  resetDynamicCatalogStoreForTests();
});

it("names the installed pi-ai version exactly as package.json pins it", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
  );
  expect(INSTALLED_PI_AI_VERSION).toBe(manifest.dependencies["@earendil-works/pi-ai"]);
});

describe("release signatures", () => {
  it("rejects a provenance entry whose log time nobody signed", async () => {
    const { store } = catalogProcess(authority, [
      { version: "1.12.0", anthropic: claudeOpus6, unsignedLogEntry: true },
    ]);
    expect(await store.refresh()).toMatchObject({
      status: "failed",
      reason: expect.stringContaining("log time is not signed"),
    });
  });

  it("judges an npm key by the signed log time, not by the date npm declares", async () => {
    const [key] = authority.trust.npmKeys;
    const expired = {
      ...authority.trust,
      npmKeys: [{ ...key!, validFor: { ...key!.validFor, end: "2026-12-01T00:00:00Z" } }],
    };
    const { store } = catalogProcess(
      authority,
      [
        {
          version: "1.12.0",
          anthropic: claudeOpus6,
          publishedAtIso: "2026-11-20T00:00:00Z",
          rekorIntegratedTimeSec: Date.parse(PUBLISHED_48H_AGO) / 1_000,
        },
      ],
      { trust: () => expired },
    );
    expect(await store.refresh()).toMatchObject({
      status: "failed",
      reason: expect.stringContaining("signing key for the signing time"),
    });
  });
});

describe("card text", () => {
  it.each([
    ["a right-to-left override", "claude-a", "Claude \u202e6 supO"],
    ["a C1 control", "claude-a", "Claude \u0085 6"],
    ["a zero-width space", "claude-a", "Claude\u200b 6"],
    ["a letter that shows nothing", "claude-a", "Claude\u3164 6"],
    ["a Cyrillic id", "cl\u0430ude-a", "Claude 6"],
  ])("discards a card with %s", async (_case, id, name) => {
    const { store } = catalogProcess(authority, [
      {
        version: "1.12.0",
        anthropic: { ...claudeOpus6, [`chat:${id}`]: validAnthropicCard(id, name) },
      },
    ]);
    expect(await store.refresh()).toMatchObject({
      addedIds: ["anthropic:claude-opus-6-0"],
      rejectedCount: 1,
    });
  });
});

describe("fallback models", () => {
  const cost = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
  const cardWith = (allowedFallbackModels: unknown) => ({
    "chat:claude-fable-6": validAnthropicCard("claude-fable-6", "Claude Fable 6", {
      compat: { forceAdaptiveThinking: true, allowedFallbackModels },
    }),
  });

  it("accepts the card but never sends its fallback models to the provider", async () => {
    const { store } = catalogProcess(authority, [
      {
        version: "1.12.0",
        anthropic: cardWith([{ provider: "anthropic", model: "claude-opus-5-6", cost }]),
      },
    ]);
    useDynamicCatalogStoreForTests(store);
    await store.refresh();
    const { model, models } = resolveRuntimeModel({ provider: "anthropic", id: "claude-fable-6" });
    let body: Record<string, unknown> | undefined;
    await models
      .getProvider("anthropic")!
      .streamSimple(
        model!,
        normalizeContext({ messages: [{ role: "user", content: "hello", timestamp: NOW_MS }] }),
        {
          apiKey: "fixture-key",
          maxRetries: 0,
          fetch: async (_url, init) => {
            body = JSON.parse(String(init?.body));
            return new Response("{}", { status: 400 });
          },
        },
      )
      .result();
    expect(body).toMatchObject({ model: "claude-fable-6" });
    expect(body).not.toHaveProperty("fallbacks");
  });

  it.each([
    ["another provider", [{ provider: "openai", model: "gpt-6", cost }]],
    ["an unknown field", [{ provider: "anthropic", model: "claude-a", cost, baseUrl: "x" }]],
    ["too many", Array(11).fill({ provider: "anthropic", model: "claude-a", cost })],
  ])("discards the card when the list names %s", async (_case, list) => {
    const { store } = catalogProcess(authority, [
      { version: "1.12.0", anthropic: { ...claudeOpus6, ...cardWith(list) } },
    ]);
    expect(await store.refresh()).toMatchObject({
      addedIds: ["anthropic:claude-opus-6-0"],
      rejectedCount: 1,
    });
  });
});

describe("looking for an unknown model", () => {
  it("asks npm again only after a quarter of an hour when npm has answered", async () => {
    let now = NOW_MS;
    const { store, requests } = catalogProcess(authority, [{ version: "1.11.0" }], {
      now: () => now,
    });
    for (const [minutes, asked] of [
      [0, 1],
      [14, 1],
      [16, 2],
    ] as const) {
      now = NOW_MS + minutes * 60_000;
      expect(await store.ensureModel("anthropic", "claude-unknown")).toBe(false);
      expect(requests).toHaveLength(asked);
    }
  });

  it("asks npm again after two minutes when npm did not answer", async () => {
    let now = NOW_MS;
    let down = true;
    const npm = catalogProcess(authority, [{ version: "1.12.0", anthropic: claudeOpus6 }]);
    const { store } = catalogProcess(authority, [], {
      now: () => now,
      fetchImpl: async (...args) => {
        if (down) throw new Error("offline");
        return npm.fetchImpl(...args);
      },
    });
    expect(await store.ensureModel(...opus6)).toBe(false);
    down = false;
    now += 60_000;
    expect(await store.ensureModel(...opus6)).toBe(false);
    now += 90_000;
    expect(await store.ensureModel(...opus6)).toBe(true);
  });

  it("makes the callers of one turn share a single wait on a silent npm", async () => {
    let now = NOW_MS;
    let waits = 0;
    const { store } = catalogProcess(authority, [], {
      now: () => now,
      onDemandWaitMs: 20,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          waits += 1;
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    });
    expect(await store.ensureModel(...opus6)).toBe(false);
    now += 20;
    const started = performance.now();
    const later = await Promise.race([
      (async () => {
        for (let step = 0; step < 50; step += 1) await store.ensureModel(...opus6);
        return "done";
      })(),
      new Promise((resolve) => setTimeout(resolve, 500, "waited again")),
    ]);
    expect(later, `after ${performance.now() - started} ms`).toBe("done");
    expect(waits).toBe(1);
  });

  it("tells every caller about a model that arrived while it was asking", async () => {
    const { store } = catalogProcess(authority, [{ version: "1.12.0", anthropic: claudeOpus6 }]);
    expect(await Promise.all([store.ensureModel(...opus6), store.ensureModel(...opus6)])).toEqual([
      true,
      true,
    ]);
    expect(await store.ensureModel(...opus6)).toBe(true);
  });
});

it("lets vision see a model that arrives after vision was first asked", async () => {
  const { store } = catalogProcess(authority, [{ version: "1.12.0", anthropic: claudeOpus6 }]);
  useDynamicCatalogStoreForTests(store);
  const before = modelAcceptsImageInput(...opus6);
  await store.refresh();
  expect([before, modelAcceptsImageInput(...opus6)]).toEqual([false, true]);
});
