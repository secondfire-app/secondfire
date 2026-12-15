import { copyFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";
import { webManifest } from "./pwa-plugin.js";

export function pixelManifest() {
  const manifest = webManifest();
  return {
    ...manifest,
    name: "Pixel",
    short_name: "Pixel",
    icons: manifest.icons.map((icon) => ({ ...icon, src: `/pixel${icon.src}` })),
  };
}

export const pixelPage: Plugin = {
  name: "koala-brand",
  // Keep old bookmark, home-screen and crawler URLs on the new artwork too.
  async writeBundle({ dir }) {
    if (!dir) return;
    const pixel = path.join(dir, "pixel");
    for (const name of await readdir(pixel)) {
      await copyFile(path.join(pixel, name), path.join(dir, name));
    }
  },
  transformIndexHtml(html) {
    return html
      .replaceAll("Rakazo", "Pixel")
      .replace(/\/(favicon\.|apple-touch-icon\.)/g, "/pixel/$1");
  },
};
