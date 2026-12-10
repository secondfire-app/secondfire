import { expect, it } from "vitest";
import { memoryHttpRequest } from "../../../memory/memory-http.js";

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
