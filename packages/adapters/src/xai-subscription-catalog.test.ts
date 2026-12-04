import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProviderCatalogCache,
  providerLiveListsModel,
} from "./runtime/pi/models/pi-live-catalog.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";
import { resolveRuntimeModel } from "./runtime/pi/pi-runtime-models.js";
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
const emptyRows = { findMany: async () => [] };
const database = {
  userModelCredential: emptyRows,
  userModelRoleChoice: emptyRows,
  spaceModelRoleChoice: emptyRows,
  userModelPreference: emptyRows,
  routine: emptyRows,
  bot: emptyRows,
  deploymentSettings: { findFirst: async () => null },
  secret: {
    findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map(row)),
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
  it("uses the user's accounts, scopes each model to the account that reported it", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth,anthropic:oauth,xai:oauth");
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.x.ai/v1/language-models");
      expect(init?.redirect).toBe("error");
      const token = new Headers(init?.headers).get("Authorization");
      if (token === "Bearer invented-a") return response([first, future, future]);
      expect(token).toBe("Bearer invented-b");
      return response([first, other]);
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

  it.each([{ ids: [] }, { ids: [future] }])(
    "needs two matching reads before trusting an unfamiliar list $ids",
    async ({ ids }) => {
      let now = 0;
      const cache = new ProviderCatalogCache({
        enabled: true,
        now: () => now,
        failureTtlMs: 5,
        fetch: async () => response(ids),
      });
      const menu = () =>
        withXaiSubscriptionModels(
          database as never,
          store,
          user,
          accounts.slice(0, 1),
          base,
          cache,
        );
      expect(await menu()).toEqual(base);
      now = 6;
      await menu();
      await vi.waitFor(async () => expect((await menu()).map((entry) => entry.id)).toEqual(ids));
    },
  );

  it("accepts short ids published only as aliases of a dated model", async () => {
    const dated = `${first}-20990101`;
    const cache = new ProviderCatalogCache({
      enabled: true,
      fetch: async () => Response.json({ models: [{ id: dated, aliases: [first, first] }] }),
    });
    expect(await cache.readXaiSubscription(row("a"), store)).toEqual([dated, first].sort());
  });

  it.each(["bytes", "count", "redirect"])(
    "rejects an invalid provider response (%s)",
    async (kind) => {
      const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
        if (kind === "redirect") {
          if (init?.redirect === "error") throw new TypeError("redirect refused");
          return response([first]);
        }
        if (kind === "count") return response(Array(1025).fill(first));
        return Response.json({ models: [{ id: first }], padding: "x".repeat(512 * 1024) });
      });
      const cache = new ProviderCatalogCache({ enabled: true, fetch });
      expect(await cache.readXaiSubscription(row("a"), store)).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("invalidates just the changed secret across two people sharing the process cache", async () => {
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) =>
      response([
        first,
        new Headers(init?.headers).get("authorization") === "Bearer invented-a" ? future : other,
      ]),
    );
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    const menu = async (person: string, index: number) => {
      const owner = accounts[index]!;
      const db = {
        secret: {
          findMany: async ({ where }: { where: { userId: string; id: { in: string[] } } }) => {
            expect(where.userId).toBe(person);
            expect(where.id.in).toEqual([owner.secretId]);
            return [row(owner.secretId)];
          },
        },
      };
      return (
        await withXaiSubscriptionModels(db as never, store, person, [owner], base, cache)
      ).map((m) => m.id);
    };
    expect(await menu("alice", 0)).toContain(future);
    expect(await menu("bob", 1)).not.toContain(future);
    cache.invalidate("xai", "a");
    expect(await menu("bob", 1)).toContain(other);
    expect(fetch).toHaveBeenCalledTimes(2);
    await menu("alice", 0);
    expect(fetch).toHaveBeenCalledTimes(3);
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

  it("keeps the original six-hour lifetime and stale answer across token rotation", async () => {
    let now = 0;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response([first]))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const cache = new ProviderCatalogCache({ enabled: true, now: () => now, ttlMs: 60, fetch });
    const read = (token: string) =>
      cache.readXaiSubscription(
        { ...row("a"), ciphertext: secret(token, 2_000_000_000_000) },
        store,
      );
    expect(await read("one")).toEqual([first]);
    now = 50;
    expect(await read("two")).toEqual([first]);
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 61;
    expect(await read("three")).toEqual([first]);
    expect(fetch).toHaveBeenCalledTimes(2);
    const marker = {
      id: "a",
      ciphertext: JSON.stringify({ kind: "oauth", reconnectRequired: true }),
    };
    expect(await cache.readXaiSubscription(marker, store)).toBeUndefined();
  });

  it("remembers the auth kind and expired material until a retry or a new version", async () => {
    const cache = new ProviderCatalogCache({ enabled: true, fetch: async () => response([first]) });
    const refresh = vi.fn();
    for (const ciphertext of ["fake-api-key", secret("old", 1)]) {
      store.load.mockClear();
      const old = { id: "negative", ciphertext };
      await cache.readXaiSubscription(old, store, refresh);
      await cache.readXaiSubscription(old, store, refresh);
      expect(store.load).toHaveBeenCalledTimes(1);
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      await cache.readXaiSubscription({ ...row("a"), id: "negative" }, store, refresh),
    ).toEqual([first]);
  });

  it("preserves a saved backup only on its own subscription when xAI retires it", async () => {
    const cache = new ProviderCatalogCache({ enabled: true, fetch: async () => response([first]) });
    const prisma = {
      ...database,
      userModelRoleChoice: {
        findMany: async ({ where }: { where: { secretId: string } }) =>
          where.secretId === "a" ? [{ provider: "xai", modelId: future }] : [],
      },
    };
    for (const id of ["a", "b"])
      expect(
        await providerLiveListsModel(prisma as never, store, user, id, "xai", future, cache),
      ).toBe(id === "a");
  });

  it("lets the picker recover a 401 first seen during validation", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 401 }));
    const cache = new ProviderCatalogCache({ enabled: true, fetch });
    const refresh = vi.fn();
    expect(await cache.readXaiSubscription(row("a"), store)).toBeUndefined();
    expect(await cache.readXaiSubscription(row("a"), store, refresh)).toBeUndefined();
    expect(refresh).toHaveBeenCalledWith("a", row("a").ciphertext);
  });
  it.each([401, 403])(
    "drops a cached discovery after HTTP %i and renews only on 401",
    async (status) => {
      let now = 0;
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(response([first, future]))
        .mockResolvedValueOnce(new Response(null, { status }));
      const cache = new ProviderCatalogCache({ enabled: true, fetch, ttlMs: 1, now: () => now });
      const onExpired = vi.fn();
      const read = () => cache.readXaiSubscription(row("a"), store, onExpired);
      await read();
      now = 2;
      await read();
      await vi.waitFor(async () => expect(await read()).toBeUndefined());
      if (status === 401) expect(onExpired).toHaveBeenCalledWith("a", row("a").ciphertext);
      else expect(onExpired).not.toHaveBeenCalled();
    },
  );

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
      .mockResolvedValueOnce(response([first, future]))
      .mockResolvedValueOnce(Response.json({ models: [{}] }));
    const cache = new ProviderCatalogCache({ enabled: true, fetch, ttlMs: 5, now: () => now });
    const read = () => cache.readXaiSubscription(row("a"), store);
    expect(await read()).toEqual([first]);
    now = 6;
    expect(await read()).toEqual([first]);
    await vi.waitFor(async () => expect(await read()).toEqual([first, future].sort()));
    now = 12;
    expect(await read()).toEqual([first, future].sort());
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(await read()).toEqual([first, future].sort());
  });

  it("skips the secret store and transport when xAI is excluded", async () => {
    vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openai-codex");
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
