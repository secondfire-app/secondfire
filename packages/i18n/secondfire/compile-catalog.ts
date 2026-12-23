import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogType } from "@lingui/cli/api";
import {
  createCompilationErrorMessage,
  createCompiledCatalog,
  getCatalogDependentFiles,
  getCatalogForFile,
  getCatalogs,
} from "@lingui/cli/api";
import { getConfig } from "@lingui/conf";

const configPath = fileURLToPath(new URL("../../../lingui.config.ts", import.meta.url));
const catalogPath = fileURLToPath(new URL("./messages.json", import.meta.url));

export async function compileSecondfireCatalog(
  filename: string,
  options: { strict?: boolean; watchFile?: (file: string) => void } = {},
) {
  const config = getConfig({ configPath });
  const relativePath = path.relative(config.rootDir, filename);
  const match = getCatalogForFile(relativePath, await getCatalogs(config));
  if (!match) throw new Error(`No Lingui catalog matches ${relativePath} in ${configPath}`);
  const { catalog, locale } = match;
  const overlays = JSON.parse(await readFile(catalogPath, "utf8")) as Record<string, CatalogType>;

  if (options.watchFile) {
    options.watchFile(catalogPath);
    for (const file of await getCatalogDependentFiles(catalog, locale)) options.watchFile(file);
  }

  // Only this compilation reads the overlays. Lingui extracts through the plain PO formatter.
  const read = catalog.read.bind(catalog);
  catalog.read = async (tag) => {
    const messages = await read(tag);
    return Object.hasOwn(overlays, tag) ? { ...messages, ...overlays[tag] } : messages;
  };
  const { messages } = await catalog.getTranslations(locale, {
    fallbackLocales: config.fallbackLocales,
    sourceLocale: config.sourceLocale,
  });
  // Keep the original lookup ids, including those that are full English sentences.
  for (const [id, text] of Object.entries(messages)) {
    if (typeof text === "string") {
      messages[id] = text
        .replaceAll("rakazo.com", "secondfire.app")
        .replace(/Rakazo|Koala Team|\bPixel\b/g, "Secondfire");
    }
  }
  const pseudoLocale = config.pseudoLocale.find((item) => item.locale === locale);
  const { source, errors } = createCompiledCatalog(locale, messages, {
    namespace: "es",
    strict: options.strict,
    pseudoLocale: pseudoLocale?.locale,
    pseudoLocaleOptions: pseudoLocale?.options,
  });
  return {
    source,
    warning: errors.length ? createCompilationErrorMessage(locale, errors) : undefined,
  };
}
