// KOALA: distribuzione
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { desktopLocaleCatalogFiles, emitDesktopLocaleCatalogs } from "./locale-catalogs.ts";

const root = path.resolve(import.meta.dirname, "..");
// KOALA: distribuzione
const pilot = process.env.KOALA_PILOT === "1";
const preset = pilot ? await import("../../koala-pilot/electron-builder.mjs") : undefined;
const desktopDefines = preset?.desktopDefines ?? {};

function replaceLiteral(source, literal, replacement, file) {
  const [before, after, ...extra] = source.split(literal);
  if (after === undefined || extra.length > 0) {
    throw new Error(`Expected one occurrence of ${literal} in ${file}`);
  }
  return before + replacement + after;
}

function koalaSources({ default: config, desktopCloudUrl, desktopComputerImage }) {
  const [scheme] = config.protocols[0].schemes;
  const replacements = {
    "src/main/page-app.ts": [["`rakazo://app/", `\`${scheme}://app/`]],
    "src/main/setup/setup-config.ts": [
      ['"https://app.rakazo.com"', JSON.stringify(desktopCloudUrl)],
    ],
    "src/main/setup/setup-window.ts": [['"setup.html"', '"koala-setup.html"']],
    "src/main/this-computer/native-stack.ts": [
      ['"ghcr.io/elie222/rakazo/computer"', JSON.stringify(desktopComputerImage)],
    ],
    "src/main/windows/deep-link.ts": [
      ['"rakazo"', JSON.stringify(scheme)],
      ["/^rakazo:", `/^${scheme}:`],
    ],
  };
  return {
    name: "koala-desktop-sources",
    setup(pluginBuild) {
      pluginBuild.onLoad(
        { filter: /[\\/](page-app|setup-config|setup-window|native-stack|deep-link)\.ts$/ },
        async ({ path: file }) => {
          const edits = replacements[path.relative(root, file).split(path.sep).join("/")];
          if (!edits) return;
          let contents = await readFile(file, "utf8");
          for (const [literal, replacement] of edits) {
            contents = replaceLiteral(contents, literal, replacement, file);
          }
          return { contents, loader: "ts", resolveDir: path.dirname(file) };
        },
      );
    },
  };
}

// Zod's main barrel re-exports all validation locales; the desktop main process only uses English.
const zodEnglishLocaleOnly = {
  name: "zod-english-locale-only",
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.(?:js|cjs)$/ }, () => ({
      contents: 'export { default as en } from "./en.js";\n',
      loader: "js",
    }));
  },
};

// KOALA: distribuzione
const localesDir = path.join(root, "dist", "locales");
const localeTags = await emitDesktopLocaleCatalogs(localesDir);
const plugins = [zodEnglishLocaleOnly, desktopLocaleCatalogFiles(localeTags)];
const koalaSetupFile = path.join(root, "dist", "koala-setup.html");
if (preset) {
  plugins.push(koalaSources(preset));
  const italian = path.join(localesDir, "it.json");
  const messages = JSON.parse(await readFile(italian, "utf8"));
  messages["This computer is unavailable because no local images are configured."] =
    "Questo computer non è disponibile perché le immagini locali non sono configurate.";
  await writeFile(italian, JSON.stringify(messages));

  const setup = path.join(root, "src", "setup-renderer", "setup.html");
  const charset = '<meta charset="utf-8" />';
  const html = replaceLiteral(
    await readFile(setup, "utf8"),
    charset,
    `${charset}\n    <meta name="application-name" content="${preset.default.productName}" />`,
    setup,
  );
  await writeFile(koalaSetupFile, html);
} else {
  await rm(koalaSetupFile, { force: true });
}

const result = await build({
  absWorkingDir: root,
  entryPoints: ["src/main/main.ts"],
  outfile: path.join(root, "dist", "main.js"),
  bundle: true,
  charset: "utf8",
  platform: "node",
  format: "esm",
  target: "node24",
  // KOALA: distribuzione
  sourcemap: !pilot,
  minifySyntax: pilot,
  metafile: true,
  // KOALA: distribuzione
  plugins,
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  external: ["electron", "electron-updater", "koffi", "@sentry/electron"],
  // Only the release workflow's builds report errors; local and agent builds never do.
  define: {
    // KOALA: distribuzione
    ...desktopDefines,
    "process.env.RAKAZO_DESKTOP_RELEASE": JSON.stringify(process.env.RAKAZO_DESKTOP_RELEASE ?? ""),
    // Self-hosted builds associated with their own passkey domain (see src/main/auth/passkeys.ts).
    "process.env.RAKAZO_PASSKEY_RP_ID": JSON.stringify(process.env.RAKAZO_PASSKEY_RP_ID ?? ""),
  },
});

const leakedCatalogs = Object.keys(result.metafile.inputs).filter(
  (file) => file.includes("src/main/locales/") || file.endsWith("src/main/locale-catalogs.ts"),
);
if (leakedCatalogs.length > 0) {
  throw new Error(`desktop main.js includes locale catalogs:\n${leakedCatalogs.join("\n")}`);
}

// An installed page app's main process: launch.ts loads it instead of main.js inside such an app.
await build({
  absWorkingDir: root,
  entryPoints: ["src/main/page-app.ts"],
  outfile: path.join(root, "dist", "page-app.js"),
  bundle: true,
  charset: "utf8",
  platform: "node",
  format: "esm",
  target: "node24",
  // KOALA: distribuzione
  sourcemap: !pilot,
  minifySyntax: pilot,
  plugins,
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  external: ["electron", "electron-updater", "koffi", "@sentry/electron"],
  define: {
    // KOALA: distribuzione
    ...desktopDefines,
    "process.env.RAKAZO_DESKTOP_RELEASE": JSON.stringify(process.env.RAKAZO_DESKTOP_RELEASE ?? ""),
  },
});

// The entry Electron starts: turns on the compile cache, then loads the bundle above.
await build({
  absWorkingDir: root,
  entryPoints: ["src/main/launch.ts"],
  outfile: path.join(root, "dist", "launch.js"),
  platform: "node",
  format: "esm",
  target: "node24",
});
