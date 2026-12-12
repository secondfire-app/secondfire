import { afterEach, expect, it, vi } from "vitest";
import * as z from "zod";
import { arkbrainClient } from "./arkbrain-client.js";
import { purgeEvents, purgePrivateEvents } from "./arkbrain-event-purges.js";

const endpoint = { base_url: "http://127.0.0.1:8000", settings: {} };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function clientWithReplies(...replies: Response[]) {
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", endpoint.base_url);
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    const reply = replies.shift();
    if (!reply) throw new Error("Unexpected memory request");
    return reply;
  });
  const client = await arkbrainClient(endpoint, "fixture");
  return { client, fetch };
}

const busy = (seconds = "10") =>
  Response.json({ code: "tenant_busy" }, { status: 503, headers: { "Retry-After": seconds } });

it("waits for Retry-After and gives up after three attempts on an exclusive route", async () => {
  vi.useFakeTimers();
  const { client, fetch } = await clientWithReplies(busy(), busy("12"), busy());
  const outcome = expect(
    client("DELETE", "/v1/admin/people/example", z.unknown()),
  ).rejects.toMatchObject({
    status: 503,
    code: "tenant_busy",
    retryAfterMs: 10_000,
  });
  await vi.advanceTimersByTimeAsync(9_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(10_001);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2_000);
  await outcome;
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("resends the identical ordinary purge after partial success and a later batch timeout", async () => {
  vi.useFakeTimers();
  const { client, fetch } = await clientWithReplies(
    busy(),
    Response.json({ deleted: 1, remaining: 3 }),
    Response.json({ code: "unavailable" }, { status: 503 }),
    Response.json({ deleted: 2, remaining: 0 }),
  );
  const outcome = expect(purgeEvents(client, "scope", { spaceId: "fixture" })).resolves.toEqual({
    deleted: 3,
    remaining: 0,
  });
  await vi.runAllTimersAsync();
  await outcome;
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(fetch.mock.calls.map(([, options]) => options?.body)).toEqual(
    Array(4).fill(JSON.stringify({ scope_id: "scope", metadata: { spaceId: "fixture" } })),
  );
});

it("counts a dry run once and drains the administrative purge through zero", async () => {
  const { client, fetch } = await clientWithReplies(
    Response.json({
      events_purged: 3,
      facts_purged: 1,
      jobs_purged: 3,
      remaining: 3,
      dry_run: true,
    }),
    Response.json({
      events_purged: 1,
      facts_purged: 1,
      jobs_purged: 1,
      remaining: 2,
      dry_run: false,
    }),
    Response.json({
      events_purged: 2,
      facts_purged: 0,
      jobs_purged: 2,
      remaining: 0,
      dry_run: false,
    }),
  );
  const filter = { source: "exact fixture", metadata: { spaceId: "fixture" } };
  await expect(purgePrivateEvents(client, "person", "scope", filter, true)).resolves.toMatchObject({
    dry_run: true,
    remaining: 3,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(purgePrivateEvents(client, "person", "scope", filter)).resolves.toEqual({
    events_purged: 3,
    facts_purged: 1,
    jobs_purged: 3,
    dry_run: false,
    remaining: 0,
  });
  expect(fetch.mock.calls.map(([, options]) => JSON.parse(String(options?.body)))).toEqual(
    [true, false, false].map((dry_run) => ({
      person_id: "person",
      scope_id: "scope",
      ...filter,
      dry_run,
    })),
  );
});

it("surfaces the forbidden agent dry run without retrying", async () => {
  const { client, fetch } = await clientWithReplies(
    Response.json({ code: "forbidden" }, { status: 403 }),
  );
  await expect(
    client("POST", "/v1/events/purge", z.unknown(), {
      scope_id: "scope",
      source: "fixture",
      dry_run: true,
    }),
  ).rejects.toMatchObject({ status: 403, code: "forbidden" });
  expect(fetch).toHaveBeenCalledTimes(1);
});
