import { readdirSync } from "node:fs";
import { webArtwork } from "@rakazo/koala-brand/web-assets";
import type { Plugin } from "vite";
import { webManifest } from "./pwa-plugin.js";

const art = webArtwork("app", readdirSync(new URL("../public/app-icons/", import.meta.url)));

export function secondfireManifest() {
  const manifest = webManifest();
  return {
    ...manifest,
    name: "Secondfire",
    short_name: "Secondfire",
    description: "Work with your team and AI agents in Secondfire.",
    background_color: "#FFFFFF",
    theme_color: "#4F5BD5",
    icons: manifest.icons.map((icon) => ({
      ...icon,
      src: `/secondfire${icon.purpose === "maskable" ? icon.src.replace("icon-", "maskable-") : icon.src}`,
    })),
  };
}

export const secondfirePage: Plugin = {
  name: "koala-brand",
  configureServer(server) {
    server.middlewares.use(art.serve);
  },
  async writeBundle({ dir }) {
    if (dir) await art.publish(dir);
  },
  transformIndexHtml(html) {
    return html
      .replaceAll("Rakazo", "Secondfire")
      .replaceAll(
        "AI agents that get real work done. Your keys, your model, your machine.",
        "Work with your team and AI agents in Secondfire. Organize projects, share documents and delegate tasks.",
      )
      .replace(/\/(favicon\.|apple-touch-icon\.|og-image\.)/g, "/secondfire/$1")
      .replace('sizes="any"', 'sizes="16x16 32x32 48x48"')
      .replace(
        'sizes="128x128" />',
        'sizes="128x128" />\n    <link rel="icon" href="/secondfire/favicon.svg" type="image/svg+xml" sizes="any" />',
      );
  },
};
