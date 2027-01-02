import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { webManifest } from "./pwa-plugin.js";
import { movePages, secondfireManifest, secondfirePage } from "./secondfire-brand.js";

function page(file: string) {
  return readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
}

it.each(["index.html", "e2e/fixtures/mixed-arabic.html"])("brands the icons in %s", (file) => {
  const html = secondfirePage.transformIndexHtml(page(file));
  expect(html.match(/href="\/secondfire\/favicon\.\w+"/g)).toEqual([
    'href="/secondfire/favicon.ico"',
    'href="/secondfire/favicon.png"',
    'href="/secondfire/favicon.svg"',
  ]);
  expect(html).toContain('sizes="16x16 32x32 48x48"');
});

it.each(["ico", "png"])("rejects a missing or ambiguous %s favicon", (extension) => {
  const index = page("index.html");
  const icon = index.split("\n").find((line) => line.includes(`/favicon.${extension}`))!;
  expect(() => secondfirePage.transformIndexHtml(index.replace(icon, ""))).toThrow(/index\.html/);
  expect(() => secondfirePage.transformIndexHtml(index.replace(icon, icon + icon))).toThrow(
    /index\.html/,
  );
});

it("keeps the installed web app identity while serving separate full-bleed maskable icons", () => {
  const { id, scope } = webManifest();
  const manifest = secondfireManifest();
  expect(manifest).toMatchObject({ id, scope, start_url: "/app" });
  const urls = new Set<string>();
  for (const { src, sizes, purpose } of manifest.icons) {
    const png = readFileSync(
      new URL(
        `../../../packages/secondfire-brand/assets/web/${src.split("/").at(-1)}`,
        import.meta.url,
      ),
    );
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    if (purpose === "maskable") expect(png[25]).toBe(2);
    urls.add(src);
  }
  expect(urls.size).toBe(4);
});

function visit(method: string, url: string) {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
    end: vi.fn(),
  };
  const next = vi.fn();
  movePages({ method, url } as IncomingMessage, res as unknown as ServerResponse, next);
  return { status: next.mock.calls.length ? "next" : res.statusCode, headers };
}

it("moves an old page address to the new one for good, keeping the query", () => {
  const old = "koala";
  const moved = visit("GET", `/app/x/${old}-chats?pratica=demo&spazio=studio`);
  expect(moved.status).toBe(308);
  expect(moved.headers.location).toBe("/app/x/secondfire-chats?pratica=demo&spazio=studio");
  expect(visit("HEAD", `/app/x/${old}-memoria`).headers.location).toBe("/app/x/secondfire-memoria");
  for (const [method, url] of [
    ["GET", "/app/x/secondfire-chats?pratica=demo"],
    ["GET", "/app/x/guida"],
    ["GET", `/app/${old}-chats`],
    ["POST", `/app/x/${old}-chats`],
    ["GET", "//["],
  ])
    expect(visit(method!, url!).status).toBe("next");
});
