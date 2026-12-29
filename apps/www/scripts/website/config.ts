import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import { webArtwork } from "@secondfire/ui-web/secondfire-assets";
import tailwindcss from "@tailwindcss/vite";
import type { AstroIntegration } from "astro";
import { defineConfig } from "astro/config";
import { BRAND_LOGOS, WORDMARK_SVG_PATH } from "../../src/brand";
import { SITE_URL } from "../../src/site";
import { appFiles, checkAppFiles } from "./app-files";
import { legacySite } from "./edition";

export function website(port: number) {
  if (legacySite) return;
  const art = webArtwork("site");
  const files = new Set([
    WORDMARK_SVG_PATH.slice(1),
    BRAND_LOGOS[1].file.slice(1),
    "secondfire/favicon.svg",
    "secondfire/og-image.png",
    ...appFiles,
  ]);
  return defineConfig({
    site: SITE_URL,
    output: "static",
    devToolbar: { enabled: false },
    srcDir: "./src/website",
    publicDir: "./src/website/public",
    integrations: [
      react(),
      sitemap(),
      {
        name: "website-artwork",
        hooks: {
          "astro:server:setup": ({ server }) => {
            server.middlewares.use(art.serve);
          },
          "astro:build:done": async ({ dir }) => {
            await art.publish(fileURLToPath(dir), files);
            checkAppFiles(dir);
          },
        },
      },
    ],
    vite: {
      plugins: [
        tailwindcss(),
        {
          // BuiCard is static. Skip the other primitives' shared loader animations in this build.
          name: "website-card",
          enforce: "pre",
          load: {
            filter: { id: /\/components\/ai\/beautiful-ui\.css$/ },
            handler: () => "",
          },
        },
      ],
      server: { strictPort: true },
      build: {
        rolldownOptions: {
          treeshake: {
            // Reading the palette does not need the unused avatar picker schema or its validator.
            manualPureFunctions: ["z"],
            // Skip unrelated renderers and styles from the shared UI entry point.
            moduleSideEffects: [
              {
                test: /\/packages\/ui-web\/src\/index\.ts$/,
                sideEffects: false,
              },
            ],
          },
        },
      },
    },
    server: { host: "127.0.0.1", port },
  });
}

// The original site alone has a searchable guide.
export const guideSearch: AstroIntegration = {
  name: "guide-search",
  hooks: {
    "astro:build:done": ({ dir }) => {
      execFileSync("pagefind", ["--site", fileURLToPath(dir)], { stdio: "inherit" });
    },
  },
};
