import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { webManifest } from "./pwa-plugin.js";
import { secondfireManifest, secondfirePage } from "./secondfire-brand.js";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

it("adds the adaptive icon after the two fallback icons in the current HTML shell", () => {
  const html = secondfirePage.transformIndexHtml(index);
  expect(html.match(/href="\/secondfire\/favicon\.\w+"/g)).toEqual([
    'href="/secondfire/favicon.ico"',
    'href="/secondfire/favicon.png"',
    'href="/secondfire/favicon.svg"',
  ]);
  expect(html).toContain('sizes="16x16 32x32 48x48"');
});

it.each(["ico", "png"])("rejects a missing or ambiguous %s favicon", (extension) => {
  const icon = index.split("\n").find((line) => line.includes(`/favicon.${extension}`))!;
  expect(() => secondfirePage.transformIndexHtml(index.replace(icon, ""))).toThrow(/index\.html/);
  expect(() => secondfirePage.transformIndexHtml(index.replace(icon, icon + icon))).toThrow(
    /index\.html/,
  );
});

it("keeps the installed web app identity while serving separate full-bleed maskable icons", () => {
  const { id, scope, start_url } = webManifest();
  const manifest = secondfireManifest();
  expect(manifest).toMatchObject({ id, scope, start_url });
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
