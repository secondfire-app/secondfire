import { appendFile, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export async function desktopBundleBuilder(bundle, root) {
  const build = (options) => bundle({ ...options, minifyWhitespace: true });
  const setupFile = path.join(root, "dist", "secondfire-setup.html");
  if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) !== "1") {
    await rm(setupFile, { force: true });
    return build;
  }

  const preset = await import("../../secondfire/electron-builder.mjs");
  const asset = path.join(root, "src", "setup-renderer", "setup.html");
  const charset = '<meta charset="utf-8" />';
  const html = rewriteSecondfireSetupPage(
    replaceLiteral(
      await readFile(asset, "utf8"),
      charset,
      `${charset}\n    <meta name="application-name" content="Secondfire" />`,
      asset,
    ),
    preset.desktopCloudUrl,
  );
  await writeFile(setupFile, html);
  const plugin = secondfireSources(root, preset);
  return (options) =>
    build({
      ...options,
      sourcemap: false,
      minifySyntax: true,
      plugins: [...options.plugins, plugin],
      define: { ...preset.desktopDefines, ...options.define },
    });
}

/** Drops the hosted cloud choice and the original example address from the setup page we ship. */
export function rewriteSecondfireSetupPage(html, exampleUrl) {
  const cloudChoice = /\n {10}<label class="choice" for="mode-cloud">[\s\S]*?\n {10}<\/label>/;
  if (!cloudChoice.test(html)) throw new Error("Expected one cloud choice in setup.html");
  let page = html.replace(cloudChoice, "");
  const existing = '<input id="mode-existing" type="radio" name="mode" value="existing" />';
  if (!page.includes(existing))
    throw new Error("Expected the existing-server choice in setup.html");
  page = page.replace(existing, existing.replace("/>", "checked />"));
  const placeholder = 'placeholder="https://rakazo.example.com"';
  if (!page.includes(placeholder)) {
    throw new Error("Expected the example server placeholder in setup.html");
  }
  page = page.replace(placeholder, `placeholder="${exampleUrl}" value="${exampleUrl}"`);
  if (/rakazo\.example\.com|Rakazo Cloud|mode-cloud/i.test(page)) {
    throw new Error("Setup page still offers the original cloud choice or example address");
  }
  return page;
}

/** A Secondfire package ships Italian plus the English strings in the bundle. Other tags fall back to English. */
export async function shippedDesktopLocaleTags(directory, tags) {
  if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) !== "1") return tags;
  const names = await readdir(directory);
  if (!names.includes("it.json")) throw new Error("Expected the Italian desktop catalog");
  await Promise.all(
    names
      .filter((name) => name !== "it.json")
      .map((name) => rm(path.join(directory, name), { force: true })),
  );
  return ["it"];
}

function replaceLiteral(source, literal, replacement, file) {
  const [before, after, ...extra] = source.split(literal);
  if (after === undefined || extra.length > 0) {
    throw new Error(`Expected one occurrence of ${literal} in ${file}`);
  }
  return before + replacement + after;
}

function schemePattern(schemes) {
  const list = Array.isArray(schemes) ? schemes : [schemes];
  const escaped = list.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return escaped.length === 1 ? escaped[0] : `(?:${escaped.join("|")})`;
}

function desktopSourceReplacements(schemes, desktopCloudUrl, desktopComputerImage) {
  const [primary] = Array.isArray(schemes) ? schemes : [schemes];
  const pattern = schemePattern(schemes);
  return {
    "src/main/point-ask/point-ask-window.ts": [
      ["Rakazo Point and Ask", "Secondfire Point and Ask"],
    ],
    "src/main/point-ask/point-overlays.ts": [["Rakazo Point", "Secondfire Point"]],
    "src/main/point-ask/linux-placer.ts": [["^Rakazo Point", "^Secondfire Point"]],
    "src/main/setup/setup-config.ts": [
      ['"https://app.rakazo.com"', JSON.stringify(desktopCloudUrl)],
    ],
    "src/main/setup/setup-window.ts": [['"setup.html"', '"secondfire-setup.html"']],
    "src/main/this-computer/native-stack.ts": [
      ['"ghcr.io/elie222/rakazo/computer"', JSON.stringify(desktopComputerImage)],
    ],
    "src/main/windows/deep-link.ts": [
      ['"rakazo"', JSON.stringify(primary)],
      [String.raw`/^rakazo:\/\/app\/`, String.raw`/^${pattern}:\/\/app\/`],
      [String.raw`/^rakazo:\/\/sso\/?(?:`, String.raw`/^${pattern}:\/\/sso\/?(?:`],
      [String.raw`/^rakazo:\/\/mcp-oauth\/?(?:`, String.raw`/^${pattern}:\/\/mcp-oauth\/?(?:`],
      ["`rakazo://app/", `\`${primary}://app/`],
    ],
  };
}

/** Applies one file's desktop replacements. A file with no entry is returned unchanged. */
export function rewriteSecondfireDesktopSource(
  relative,
  source,
  schemes,
  desktopCloudUrl,
  desktopComputerImage,
) {
  const edits = desktopSourceReplacements(schemes, desktopCloudUrl, desktopComputerImage)[relative];
  if (!edits) return source;
  let contents = source;
  for (const [literal, replacement] of edits)
    contents = replaceLiteral(contents, literal, replacement, relative);
  return contents;
}

function secondfireSources(root, { default: config, desktopCloudUrl, desktopComputerImage }) {
  const { schemes } = config.protocols[0];
  const replacements = desktopSourceReplacements(schemes, desktopCloudUrl, desktopComputerImage);
  return {
    name: "secondfire-desktop-sources",
    setup(pluginBuild) {
      pluginBuild.onLoad(
        {
          filter:
            /[\\/](point-ask-window|point-overlays|linux-placer|page-app|setup-config|setup-window|native-stack|deep-link|linux-update-signature)\.ts$/,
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

/** These windows run before the web renderer and always use the dark token sheet. */
export async function brandDesktopWindows(dist) {
  const logo = await readFile(
    new URL("../../../packages/secondfire-brand/assets/wordmark-dark.svg", import.meta.url),
  );
  const image = `<img width="164" height="28" src="data:image/svg+xml;base64,${logo.toString("base64")}" alt="Secondfire" />`;
  for (const [file, name] of [
    ["secondfire-setup.html", "Rakazo"],
    ["offline.html", "Secondfire"],
  ]) {
    const target = path.join(dist, file);
    const stylesheet = file === "offline.html" ? "offline.css" : "setup.css";
    await appendFile(
      path.join(dist, stylesheet),
      "\n:root { --background: #18191c; }\n.titlebar { padding-block: 14px; }\n",
    );
    const html = await readFile(target, "utf8");
    await writeFile(
      target,
      replaceLiteral(html, `<span class="titlebar-name">${name}</span>`, image, file),
    );
  }
}
