import { fileURLToPath } from "node:url";
import { webArtwork } from "@secondfire/ui-web/secondfire-assets";
import type { AstroIntegration } from "astro";
import { BRAND_KIT_PATH } from "./brand";
import { marketing } from "./marketing-site";

const art = webArtwork("site");

export const secondfireAssets: AstroIntegration = {
  name: "secondfire-assets",
  hooks: {
    "astro:config:setup": ({ injectRoute }) => {
      if (!marketing.integration) {
        injectRoute({ pattern: BRAND_KIT_PATH, entrypoint: "./src/secondfire-downloads.astro" });
        injectRoute({ pattern: "/brand.md", entrypoint: "./src/secondfire-downloads.md.ts" });
      }
    },
    "astro:server:setup": ({ server }) => {
      server.middlewares.use(art.serve);
    },
    "astro:build:done": async ({ dir }) => {
      await art.publish(fileURLToPath(dir));
    },
  },
};
