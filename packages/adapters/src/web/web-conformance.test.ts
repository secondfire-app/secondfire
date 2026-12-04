import type { AdapterContext, WebProvider } from "@rakazo/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeWebProvider } from "../providers/web/fake/fake-web.js";
import { KeenableWebProvider } from "../providers/web/keenable/keenable-web.js";
import { keenableMcpFixture } from "../providers/web/keenable/keenable-web.test-support.js";
import {
  KeylessHttpWebProvider,
  parseDuckDuckGoResults,
} from "../providers/web/keyless-http/keyless-http-web.js";
import { ParallelWebProvider } from "../providers/web/parallel/parallel-web.js";
import { parallelMcpFixture } from "../providers/web/parallel/parallel-web.test-support.js";

import { createWebProvider } from "./web-provider-factory.js";

afterEach(() => vi.unstubAllEnvs());

const ctx: AdapterContext = {
  operationId: "1",
  traceId: "1",
  spaceId: "w",
  userId: "u",
  signal: new AbortController().signal,
};

const publicResolver = async () => [{ address: "203.0.113.10", family: 4 as const }];

/**
 * Offline conformance: every WebProvider must advertise search+fetch and honor
 * the request shape. Callers inject fetch/backends so this stays offline.
 */
async function assertWebConformance(provider: WebProvider) {
  const desc = provider.describe();
  expect(desc.capabilities.search).toBe(true);
  expect(desc.capabilities.fetch).toBe(true);
  expect(desc.capabilities.readability).toBe(true);
  expect(desc.contractVersion).toBe("1");

  const hits = await provider.search({ query: "q", maxResults: 3 }, ctx);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits[0]?.url).toMatch(/^https?:\/\//);

  const page = await provider.fetch({ url: hits[0]!.url, maxChars: 500 }, ctx);
  expect(page.title).toBeTruthy();
  expect(page.text.length).toBeGreaterThan(0);
}

describe("web provider conformance", () => {
  it("holds for Parallel through the real MCP transport (offline)", async () => {
    await assertWebConformance(new ParallelWebProvider(parallelMcpFixture().network));
  });
  it("holds for Keenable through the real MCP transport (offline)", async () => {
    await assertWebConformance(new KeenableWebProvider(keenableMcpFixture().network));
  });

  it("tries configured search providers in order when they return temporary errors", async () => {
    vi.stubEnv("WEB_PROVIDER", " Parallel, keyless ");
    const calls: string[] = [];
    const peer = parallelMcpFixture({
      call: async () => {
        calls.push("parallel");
        return new Response(null, { status: 429 });
      },
    });
    const provider = createWebProvider(undefined, {
      ...peer.network,
      fetch: async (input, init) => {
        const url = new URL(new Request(input, init).url);
        if (url.hostname === "html.duckduckgo.com") {
          calls.push("keyless");
          return new Response(
            '<div class="result"><a class="result__a" href="https://example.test/page">Fallback</a></div>',
          );
        }
        return peer.fetch(input, init);
      },
    });

    expect(await provider.search({ query: "q" }, ctx)).toEqual([
      { url: "https://example.test/page", title: "Fallback", snippet: "" },
    ]);
    expect(peer.calls.map((call) => call.name)).toEqual(["web_search"]);
    expect(calls).toEqual(["parallel", "keyless"]);
  });

  it("rejects an excluded provider even in a fallback list with a configured key", () => {
    vi.stubEnv("WEB_SEARCH_API_KEY", "synthetic-key");
    const fetch = vi.fn<typeof globalThis.fetch>();
    expect(() => createWebProvider("parallel, brave, keyless", { fetch })).toThrow(
      'Unknown web provider "brave"',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["brave", "exa", "octen", "searxng"])(
    "refuses the unapproved %s provider before sending any request",
    (name) => {
      vi.stubEnv("WEB_SEARCH_API_KEY", "synthetic-key");
      const fetch = vi.fn<typeof globalThis.fetch>();
      expect(() => createWebProvider(name, { fetch })).toThrow(`Unknown web provider "${name}"`);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("holds for fake (offline)", async () => {
    const fake = new FakeWebProvider();
    fake.searchHits = [{ title: "Hit", url: "https://example.test/page", snippet: "…" }];
    fake.fetchResult = {
      url: "https://example.test/page",
      title: "Hit",
      text: "body",
      truncated: false,
    };
    await assertWebConformance(fake);
  });

  it("holds for keyless HTTP with an injected backend (offline)", async () => {
    const searchEndpoint = "https://search.example.test/html/";
    const searchHtml = `
      <div class="result">
        <a class="result__a" href="https://example.test/a">Alpha</a>
        <div class="result__snippet">Snippet</div>
      </div>`;
    const pageHtml = `<html><title>Page</title><body><p>Readable body text for conformance.</p></body></html>`;
    const fetchMock: typeof fetch = async (input) => {
      const href = String(input);
      if (href.startsWith(searchEndpoint)) {
        return new Response(searchHtml, { status: 200 });
      }
      return new Response(pageHtml, { status: 200, headers: { "content-type": "text/html" } });
    };
    const provider = new KeylessHttpWebProvider({
      fetch: fetchMock,
      resolveHostname: publicResolver,
      searchBackend: {
        id: "test-html",
        endpoint: searchEndpoint,
        parse: parseDuckDuckGoResults,
      },
    });
    await assertWebConformance(provider);
  });
});
