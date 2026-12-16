import { copyFile, readdir } from "node:fs/promises";
import path from "node:path";
import type { Plugin } from "vite";
import { webManifest } from "./pwa-plugin.js";

export function pixelManifest() {
  const manifest = webManifest();
  return {
    ...manifest,
    name: "Secondfire",
    short_name: "Secondfire",
    description: "Work with your team and AI agents in Secondfire.",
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
      .replaceAll("Rakazo", "Secondfire")
      .replaceAll(
        "AI agents that get real work done. Your keys, your model, your machine.",
        "Work with your team and AI agents in Secondfire. Organize projects, share documents and delegate tasks.",
      )
      .replace(/\/(favicon\.|apple-touch-icon\.)/g, "/pixel/$1");
  },
};
