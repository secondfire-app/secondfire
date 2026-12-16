import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { secondfireManifest } from "./koala-brand.js";
import { webManifest } from "./pwa-plugin.js";

it("keeps the installed web app identity while serving separate full-bleed maskable icons", () => {
  const { id, scope, start_url } = webManifest();
  const manifest = secondfireManifest();
  expect(manifest).toMatchObject({ id, scope, start_url });
  const urls = new Set<string>();
  for (const { src, sizes, purpose } of manifest.icons) {
    const png = readFileSync(
      new URL(`../../../packages/koala-brand/assets/web/${src.split("/").at(-1)}`, import.meta.url),
    );
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    if (purpose === "maskable") expect(png[25]).toBe(2);
    urls.add(src);
  }
  expect(urls.size).toBe(4);
});
