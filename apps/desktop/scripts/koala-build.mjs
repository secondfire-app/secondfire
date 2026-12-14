import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export async function desktopBundleBuilder(build, root) {
  const setupFile = path.join(root, "dist", "koala-setup.html");
  if (process.env.KOALA_PILOT !== "1") {
    await rm(setupFile, { force: true });
    return build;
  }

  const preset = await import("../../koala-pilot/electron-builder.mjs");
  const asset = path.join(root, "src", "setup-renderer", "setup.html");
  const charset = '<meta charset="utf-8" />';
  const html = replaceLiteral(
    await readFile(asset, "utf8"),
    charset,
    `${charset}\n    <meta name="application-name" content="${preset.default.productName}" />`,
    asset,
  );
  await writeFile(setupFile, html);
  const plugin = koalaSources(root, preset);
  return (options) =>
    build({
      ...options,
      sourcemap: false,
      minifySyntax: true,
      plugins: [...options.plugins, plugin],
      define: { ...preset.desktopDefines, ...options.define },
    });
}

function replaceLiteral(source, literal, replacement, file) {
  const [before, after, ...extra] = source.split(literal);
  if (after === undefined || extra.length > 0) {
    throw new Error(`Expected one occurrence of ${literal} in ${file}`);
  }
  return before + replacement + after;
}

export function desktopSourceReplacements(scheme, desktopCloudUrl, desktopComputerImage) {
  return {
    "src/main/setup/setup-config.ts": [
      ['"https://app.rakazo.com"', JSON.stringify(desktopCloudUrl)],
    ],
    "src/main/setup/setup-window.ts": [['"setup.html"', '"koala-setup.html"']],
    "src/main/this-computer/native-stack.ts": [
      ['"ghcr.io/elie222/rakazo/computer"', JSON.stringify(desktopComputerImage)],
    ],
    "src/main/windows/deep-link.ts": [
      ['"rakazo"', JSON.stringify(scheme)],
      [String.raw`/^rakazo:\/\/app\/`, String.raw`/^${scheme}:\/\/app\/`],
      [String.raw`/^rakazo:\/\/sso\/?(?:`, String.raw`/^${scheme}:\/\/sso\/?(?:`],
      [String.raw`/^rakazo:\/\/mcp-oauth\/?(?:`, String.raw`/^${scheme}:\/\/mcp-oauth\/?(?:`],
      ["`rakazo://app/", `\`${scheme}://app/`],
    ],
  };
}

/** Applies one file's desktop replacements. A file with no entry is returned unchanged. */
export function rewriteKoalaDesktopSource(
  relative,
  source,
  scheme,
  desktopCloudUrl,
  desktopComputerImage,
) {
  const edits = desktopSourceReplacements(scheme, desktopCloudUrl, desktopComputerImage)[relative];
  if (!edits) return source;
  let contents = source;
  for (const [literal, replacement] of edits)
    contents = replaceLiteral(contents, literal, replacement, relative);
  return contents;
}

function koalaSources(root, { default: config, desktopCloudUrl, desktopComputerImage }) {
  const [scheme] = config.protocols[0].schemes;
  const replacements = desktopSourceReplacements(scheme, desktopCloudUrl, desktopComputerImage);
  return {
    name: "koala-desktop-sources",
    setup(pluginBuild) {
      pluginBuild.onLoad(
        {
          filter:
            /[\\/](page-app|setup-config|setup-window|native-stack|deep-link|linux-update-signature)\.ts$/,
        },
        async ({ path: file }) => {
          const relative = path.relative(root, file).split(path.sep).join("/");
          if (relative === "src/main/updates/linux-update-signature.ts") {
            return {
              contents: `
                export class SignatureUnreachableError extends Error {}
                export async function verifyDownloadedLinuxUpdate() {
                  throw new Error("Desktop updates are disabled.");
                }
              `,
              loader: "js",
            };
          }
          const edits = replacements[relative];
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
