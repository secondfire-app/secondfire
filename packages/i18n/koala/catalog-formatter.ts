import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { CatalogFormatter } from "@lingui/conf";

export const koalaCatalogPath = fileURLToPath(new URL("./messages.json", import.meta.url));

export function withKoalaTranslations(base: CatalogFormatter): CatalogFormatter {
  return {
    ...base,
    async parse(content, context) {
      const messages = await base.parse(content, context);
      // The template only describes source strings. Apply overrides to locale catalogs before
      // Lingui resolves fallbacks and compiles ICU messages.
      if (context.locale === undefined) return messages;
      const overlays = JSON.parse(await readFile(koalaCatalogPath, "utf8")) as Record<
        string,
        typeof messages
      >;
      return { ...messages, ...overlays[context.locale] };
    },
  };
}
