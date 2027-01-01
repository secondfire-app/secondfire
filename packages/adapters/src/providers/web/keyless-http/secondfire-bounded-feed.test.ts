import type { AdapterContext } from "@secondfire/adapter-kit";
import { expectLinearTime } from "@secondfire/contracts/test-timing";
import { describe, expect, it } from "vitest";
import { KeylessHttpWebProvider } from "./keyless-http-web.js";

const ctx: AdapterContext = {
  operationId: "1",
  traceId: "1",
  spaceId: "w",
  userId: "u",
  signal: new AbortController().signal,
};

const publicResolver = async () => [{ address: "203.0.113.10", family: 4 as const }];

describe("bounded feed reader", () => {
  it("keeps both entries, the CDATA description and the links at 4,000 levels", async () => {
    const feed = nestedFeed(4_000, true);
    const provider = new KeylessHttpWebProvider({
      fetch: async () => new Response(feed, { headers: { "content-type": "application/rss+xml" } }),
      resolveHostname: publicResolver,
    });
    await expectLinearTime(async () => {
      const result = await provider.fetch({ url: "https://example.test/feed" }, ctx);
      expect(result).toMatchObject({ title: "Deep news", truncated: false });
      expectKeptFeed(result.text);
    });
  });

  it("keeps the same feed when one element is left open", async () => {
    const feed = nestedFeed(4_000, false);
    const provider = new KeylessHttpWebProvider({
      fetch: async () => new Response(feed, { headers: { "content-type": "application/rss+xml" } }),
      resolveHostname: publicResolver,
    });
    await expectLinearTime(async () => {
      const result = await provider.fetch({ url: "https://example.test/feed" }, ctx);
      expect(result).toMatchObject({ title: "Deep news", truncated: false });
      expectKeptFeed(result.text);
    });
  });

  it("keeps the first description and the last entry of a feed of about 2 MB", async () => {
    const filler = "Kept page ".repeat(200_000);
    const feed =
      `<rss version="2.0"><channel><item><title>Big first</title>` +
      `<description><![CDATA[${filler}]]></description></item>` +
      `<item><title>Big second</title><link>https://example.test/big-second</link>` +
      `<description>Tail body</description></item></channel></rss>`;
    expect(feed.length).toBeGreaterThan(2_000_000);
    const provider = new KeylessHttpWebProvider({
      fetch: async () => new Response(feed, { headers: { "content-type": "application/rss+xml" } }),
      resolveHostname: publicResolver,
    });
    await expectLinearTime(async () => {
      const first = await provider.fetch({ url: "https://example.test/wide" }, ctx);
      expect(first).toMatchObject({ title: "Big first", truncated: true });
      expect(first.text).toContain("Kept page");
      const tail = await provider.fetch(
        { url: "https://example.test/wide", offset: 2_000_000 },
        ctx,
      );
      expect(tail.text).toContain("Big second");
      expect(tail.text).toContain("https://example.test/big-second");
      expect(tail.text).toContain("Tail body");
    });
  });
});

function nestedFeed(levels: number, closed: boolean): string {
  const nest = "<d>".repeat(levels) + "</d>".repeat(closed ? levels : levels - 1);
  return (
    `<rss version="2.0"><channel><title>Deep news</title>` +
    `<item><title>First title</title><link>https://example.test/first</link>` +
    `<description><![CDATA[Kept description <a href="https://example.test/details">the report</a>]]></description>` +
    nest +
    `</item><item><title>Second title</title><link>https://example.test/second</link>` +
    `<description>Second body</description></item></channel>${closed ? "</rss>" : ""}`
  );
}

function expectKeptFeed(text: string) {
  expect(text).toMatch(/(^|\n)First title\nhttps:\/\/example\.test\/first\n/);
  expect(text).toContain("Kept description");
  expect(text).toContain("the report (https://example.test/details)");
  expect(text).not.toContain("<![CDATA[");
  expect(text).toMatch(/\n\nSecond title\nhttps:\/\/example\.test\/second\nSecond body/);
}
