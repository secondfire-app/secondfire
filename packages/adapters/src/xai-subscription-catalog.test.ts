import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderCatalogCache, providerLiveListsModel } from "./pi-live-catalog.js";
import { listPiCatalog } from "./pi-models.js";
import { resolveRuntimeModel } from "./pi-runtime-models.js";
import { withXaiSubscriptionModels } from "./xai-subscription-catalog.js";

const base = listPiCatalog().filter((entry) => entry.provider === "xai");
const first = base[0]!.id;
const future = "grok-future-test";
const other = "grok-another-test";
const accounts = ["a", "b"].map((id) => ({ id, provider: "xai", secretId: id }));
const secret = (id: string, expires = Date.now() + 60_000) =>
  JSON.stringify({
    kind: "oauth",
    credential: { type: "oauth", access: `invented-${id}`, refresh: "fake-refresh", expires },
  });
const row = (id: string) => ({ id, ciphertext: secret(id, 2_000_000_000_000) });
const database = {
  secret: {
    findMany: vi.fn(async () => accounts.map(({ id }) => row(id))),
    findFirst: vi.fn(async ({ where }: { where: { id: string } }) => row(where.id)),
  },
};
const store = { load: vi.fn(async (value: string) => value) };
const user = "person-example";
const response = (ids: string[]) => Response.json({ models: ids.map((id) => ({ id })) });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Grok subscription catalog", () => {
  it("uses the user's accounts, accepts new-only lists and scopes each model to the account that reported it", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,anthropic:oauth,xai:oauth");
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.x.ai/v1/language-models");
      expect(init?.redirect).toBe("error");
      const token = new Headers(init?.headers).get("Authorization");
      if (token === "Bearer invented-a") return response([first, future, future]);
      expect(token).toBe("Bearer invented-b");
      return response([other]);
    });
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    const load = () =>
      withXaiSubscriptionModels(database as never, store, user, accounts, base, cache);
    const result = await load();
    expect(result.map((m) => m.id).sort()).toEqual([first, future, other].sort());
    expect(result.find((m) => m.id === future)).toMatchObject({ live: true, credentialIds: ["a"] });
    expect(result.find((m) => m.id === other)?.credentialIds).toEqual(["b"]);
    expect(database.secret.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: user, spaceId: null, id: { in: ["a", "b"] } } }),
    );
    expect(
      await providerLiveListsModel(database as never, store, user, "a", "xai", future, cache),
    ).toBe(true);
    expect(
      await providerLiveListsModel(database as never, store, user, "b", "xai", future, cache),
    ).toBe(false);
    expect(resolveRuntimeModel({ provider: "xai", id: future }).model).toMatchObject({
      id: future,
      provider: "xai",
      api: "openai-responses",
      baseUrl: "https://api.x.ai/v1",
    });
    await load();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("distinguishes a valid empty list from a failed read and keeps foreign accounts out of new choices", async () => {
    const fetch = vi.fn(async (_: unknown, init?: RequestInit) => {
      if (new Headers(init?.headers).get("Authorization") === "Bearer invented-a")
        return response([]);
      return new Response(null, { status: 503 });
    });
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    const result = await withXaiSubscriptionModels(
      database as never,
      store,
      user,
      accounts,
      base,
      cache,
    );
    expect(result).toHaveLength(base.length);
    expect(result.every((entry) => entry.credentialIds?.join() === "b")).toBe(true);
  });

  it("keeps subscription reads off for API keys, retired sign-ins and disabled deployments", async () => {
    const fetch = vi.fn();
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    for (const ciphertext of [
      "fake-api-key",
      JSON.stringify({ kind: "oauth", reconnectRequired: true }),
    ]) {
      expect(await cache.readXaiSubscription({ id: "a", ciphertext }, store)).toBeUndefined();
    }
    vi.stubEnv("RAKAZO_LIVE_MODEL_CATALOG", "off");
    const before = store.load.mock.calls.length;
    expect(
      await new ProviderCatalogCache({ fetch }).readXaiSubscription(row("a"), store),
    ).toBeUndefined();
    expect(store.load).toHaveBeenCalledTimes(before);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks the existing refresh path for an expired credential without sending the token", async () => {
    const fetch = vi.fn();
    const refresh = vi.fn();
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    expect(
      await cache.readXaiSubscription(
        { id: "expired", ciphertext: secret("a", 1) },
        store,
        refresh,
      ),
    ).toBeUndefined();
    expect(refresh).toHaveBeenCalledWith("expired");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refreshes an account's list on a later read and retains the last good answer after malformed data", async () => {
    let now = 0;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response([first]))
      .mockResolvedValueOnce(response([future]))
      .mockResolvedValueOnce(Response.json({ models: [{}] }));
    const cache = new ProviderCatalogCache({ enabled: true, fetch, ttlMs: 5, now: () => now });
    const read = () => cache.readXaiSubscription(row("a"), store);
    expect(await read()).toEqual([first]);
    now = 6;
    expect(await read()).toEqual([first]);
    await vi.waitFor(async () => expect(await read()).toEqual([future]));
    now = 12;
    expect(await read()).toEqual([future]);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(await read()).toEqual([future]);
  });

  it("skips the secret store and transport when OAuth is disabled", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "xai:api-key");
    const fetch = vi.fn();
    expect(
      await withXaiSubscriptionModels(
        database as never,
        store,
        user,
        accounts,
        base,
        new ProviderCatalogCache({ enabled: true, fetch }),
      ),
    ).toEqual(base);
    expect(database.secret.findMany).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
