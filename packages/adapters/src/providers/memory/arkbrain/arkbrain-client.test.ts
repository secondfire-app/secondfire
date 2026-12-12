import { expect, it, vi } from "vitest";
import * as z from "zod";
import { memoryHttpRequest } from "../../../memory/memory-http.js";
import { arkbrainClient, classifyArkbrainEndpoint } from "./arkbrain-client.js";

it("carries a 429 Retry-After to the memory caller", async () => {
  const request = (retryAfter: string) =>
    memoryHttpRequest({
      url: "https://memory.example.test",
      method: "PATCH",
      timeoutMs: 1000,
      service: "Arkbrain",
      fetch: async () =>
        new Response(null, { status: 429, headers: { "Retry-After": retryAfter } }),
    });
  await expect(request("45")).resolves.toEqual({ ok: false, status: 429, retryAfterMs: 45_000 });
  await expect(request("invalid")).resolves.toEqual({ ok: false, status: 429 });
});

it.each([
  "http://192.0.2.3",
  "http://192.168.1.3",
  "http://example.test",
  "http://localhost/route",
])("refuses non-loopback HTTP or a route prefix at %s", async (url) => {
  await expect(classifyArkbrainEndpoint(url)).rejects.toMatchObject({ kind: "BAD_REQUEST" });
});

it("accepts loopback and Unix endpoints", async () => {
  await expect(classifyArkbrainEndpoint("http://localhost:8765")).resolves.toMatchObject({
    base_url: "http://127.0.0.1:8765",
  });
  await expect(classifyArkbrainEndpoint("http://[::1]:8765")).resolves.toMatchObject({
    base_url: "http://[::1]:8765",
  });
  await expect(classifyArkbrainEndpoint("http+unix://%2Ftmp%2Farkbrain.sock")).resolves.toEqual({
    base_url: "http+unix://%2Ftmp%2Farkbrain.sock",
    settings: {},
  });
});

it.each([
  [503, { code: "unavailable" }, { errorCode: "unavailable" }],
  [
    409,
    { code: "import_changed", changed: ["fixture"] },
    { errorCode: "import_changed", changed: ["fixture"] },
  ],
  [403, { code: "forbidden" }, { errorCode: "forbidden" }],
  [413, { code: "body_too_large" }, { errorCode: "body_too_large" }],
])("preserves Arkbrain error details for HTTP %i", async (status, data, error) => {
  await expect(
    memoryHttpRequest({
      url: "http://127.0.0.1",
      method: "POST",
      service: "Arkbrain",
      timeoutMs: 1000,
      readErrorCode: true,
      fetch: async () => new Response(JSON.stringify(data), { status }),
    }),
  ).resolves.toEqual({ ok: false, status, ...error });
});

it("uses the extended deadline only for person exports", async () => {
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));
  const timeout = vi.spyOn(AbortSignal, "timeout");
  try {
    const client = await arkbrainClient({ base_url: "http://127.0.0.1", settings: {} }, "fixture");
    await client("GET", "/v1/admin/people/example/export?version=4", z.object({}));
    await client("GET", "/v1/admin/groups/example/export", z.object({}));
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([120_000, 15_000]);
  } finally {
    fetch.mockRestore();
    timeout.mockRestore();
    vi.unstubAllEnvs();
  }
});
