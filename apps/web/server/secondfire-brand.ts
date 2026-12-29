import { readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { webArtwork } from "@secondfire/secondfire-brand/web-assets";
import { renamedPagePath } from "@secondfire/secondfire-guide/nav-links";
import type { Plugin } from "vite";
import { webManifest } from "./pwa-plugin.js";

const art = webArtwork("app", readdirSync(new URL("../public/app-icons/", import.meta.url)));

function replaceLiteral(html: string, literal: string, replacement: string) {
  const [before, after, ...extra] = html.split(literal);
  if (after === undefined || extra.length > 0) {
    throw new Error(`Expected one occurrence of ${literal} in index.html`);
  }
  return before + replacement + after;
}

function secondfireIndexHtml(html: string) {
  const ico = 'href="/favicon.ico" sizes="any"';
  const png = 'href="/favicon.png" type="image/png" sizes="128x128" />';
  const svg = '<link rel="icon" href="/secondfire/favicon.svg" type="image/svg+xml" sizes="any" />';
  const sized = replaceLiteral(html, ico, 'href="/favicon.ico" sizes="16x16 32x32 48x48"');
  return replaceLiteral(sized, png, `${png}\n    ${svg}`)
    .replaceAll("Rakazo", "Secondfire")
    .replaceAll(
      "AI agents that get real work done. Your keys, your model, your machine.",
      "Work with your team and AI agents in Secondfire. Organize projects, share documents and delegate tasks.",
    )
    .replace(/"\/(favicon\.|apple-touch-icon\.|og-image\.)/g, '"/secondfire/$1');
}

export function secondfireManifest() {
  const manifest = webManifest();
  return {
    ...manifest,
    name: "Secondfire",
    short_name: "Secondfire",
    description: "Work with your team and AI agents in Secondfire.",
    // "/" is the public website on secondfire.app; an installed app must open the app.
    start_url: "/app",
    background_color: "#FFFFFF",
    theme_color: "#4F5BD5",
    icons: manifest.icons.map((icon) => ({
      ...icon,
      src: `/secondfire${icon.purpose === "maskable" ? icon.src.replace("icon-", "maskable-") : icon.src}`,
    })),
  };
}

/** Bookmarks, emails and notifications with an old page address land on the new one. */
export function movePages(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const url = URL.parse(req.url ?? "/", "http://page.invalid");
  const pathname = url && renamedPagePath(url.pathname);
  if (!pathname || (req.method !== "GET" && req.method !== "HEAD")) return next();
  res.statusCode = 308;
  res.setHeader("location", pathname + url.search);
  // Permanent, but not cached: returning to a release without the new names stays possible.
  res.setHeader("cache-control", "no-store");
  res.end();
}

export const secondfirePage = {
  name: "koala-brand",
  configureServer(server) {
    server.middlewares.use(movePages);
    server.middlewares.use(art.serve);
  },
  configurePreviewServer(server) {
    server.middlewares.use(movePages);
  },
  async writeBundle({ dir }) {
    if (dir) await art.publish(dir);
  },
  transformIndexHtml: secondfireIndexHtml,
} satisfies Plugin;
