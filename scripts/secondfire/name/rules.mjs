// Review display changes and quoted symbol rewrites outside known test and comment
// contexts. Other source rewrites still need a human diff and the remaining-name check.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { MIGRATIONS } from "../rename-markers.mjs";

const frozen =
  /(?:^|\/)(?:LICENSE|NOTICE|COPYING)(?:\.[^/]+)?$|^docs\/secondfire\/UPSTREAM$|^scripts\/(?:secondfire\/name\/|checks\/secondfire-original-name[.-])/i;
const protectedLine =
  /copyright|©|SPDX-|elie222\/rakazo|github\.com\/[^/\s]+\/rakazo|ghcr\.io\/\S*rakazo/i;
const mobileModule = /(?<=modules\/)rakazo-(?=[a-z-]+\b)/g;
const internalPath =
  /rakazo-(?=(?:bot|export)\.(?:js|ts)\b|(?:icon|logo|mascot|mark|wordmark)(?:-preview|-72)?\.(?:png|webp|svg)\b)/g;

function fixed(file) {
  // pnpm pins patch bytes, including comments, in the frozen lockfile.
  return MIGRATIONS.test(file) || file.endsWith(".patch") || frozen.test(file);
}

function paths(text) {
  return text
    .replace(mobileModule, "secondfire-")
    .replace(internalPath, "secondfire-")
    .replaceAll("agent-import-rakazo-export", "agent-import-secondfire-export")
    .replaceAll("Rakazo.icon", "Secondfire.icon");
}

export function originalPath(file) {
  return fixed(file) ? file : paths(file);
}

// Keep native class names and exported JS properties. These types and local helpers
// are consumed together by one build, unlike the page and preload globals.
const symbols =
  /Rakazo(?=Bot(?:ArchiveEntry|Import|Export)|Routine\b|Desktop[A-Z]|Desktop\b|Setup\b|Session\b|Job[A-Z]|Job\b|Introspection\b|Health\b|Container\b|Files\b|Skill\b|File\b)|(?<=\b(?:parse|read|spend|pick|set))Rakazo(?=[A-Z])|\brakazo(?=BotExportPaths|Routine(?:Name|Schedulable)|ExportErrorText)/g;

// A new upstream package might be a published dependency. Review it before changing scope.
const workspace =
  /^(?:adapter-kit|adapters|alpha|api|auth|beta|chat-ui|contracts|core|db|desktop|exact|i18n|leaf|logging|memory|mobile|page-kit|protected-browser|secondfire(?:-brand|-guide)?|testkit|ui-tokens|ui-web|updater|web|worker|www)$/;

const localSymbols =
  /\b(?:rakazo(?:Candidate|Id|Input|Pwa|ImportErrorText|Boxes|SkillAvailable)|Rakazo(?:BotAvatar|AppUsageNative|CallNative))\b/g;

function source(file, line) {
  let text = paths(line)
    // The npm CLI is external. Older Compose manifests start the supervisor by package name.
    .replace(/@rakazo(?=\\?\/([\w-]*))/g, (scope, name) =>
      !name || workspace.test(name) || /secondfire-rename-|secondfire\/rename-code/.test(file)
        ? "@secondfire"
        : scope,
    )
    .replace(/--filter rakazo\b/g, "--filter secondfire")
    .replace(/(?:\b|(?<=%2F))rakazo(?=(?:\\?\.example)?\\?\.test\b)/gi, (name) =>
      name === "RAKAZO" ? "SECONDFIRE" : "secondfire",
    )
    .replaceAll(
      "Rakazo/0.1 (+https://github.com/elie222/rakazo",
      "Secondfire/0.1 (+https://github.com/elie222/rakazo",
    )
    .replace(
      /\brakazo-(?=(?:logo|bot|organic)-avatar|mascot-|avatar-(?:breathe|spin))/g,
      "secondfire-",
    );
  if (file === "package.json") text = text.replace('"name": "rakazo"', '"name": "secondfire"');
  if (file.startsWith("apps/mobile/modules/") && file.endsWith("/package.json"))
    text = text.replace('"name": "rakazo-', '"name": "secondfire-');
  text = text.replace(
    /(?<="modules", ")rakazo-|(?<=:)rakazo-(?=(?:notifications|live-audio):test)/g,
    "secondfire-",
  );
  if (file.startsWith("apps/mobile/modules/") && /\.(?:kt|xml)$/.test(file))
    text = text.replace(/(?<=R\.string\.|<string name=")rakazo_/g, "secondfire_");
  if (file.startsWith("apps/mobile/") && file.includes(".test."))
    text = text.replace(
      /\brakazo_(?=(?:channel|call|live|scheduled|attention|replied)_|replied\b)/g,
      "secondfire_",
    );
  return text;
}

function renameSymbols(file, text) {
  if (script.test(file) || file.endsWith("no-unreferenced-exports.baseline.json")) {
    text = text.replace(localSymbols, (name) =>
      name.replace("rakazo", "secondfire").replace("Rakazo", "Secondfire"),
    );
    if (file.endsWith("/bot-export-picker.tsx"))
      text = text.replace(/\brakazo(?= = path| \?| \|\|| &&)/g, "ownExport");
    if (file === "apps/web/e2e/bots/agent-import.spec.ts")
      text = text.replace(/\brakazo(?= = panel|\.getByTestId)/g, "ownExport");
    if (file === "apps/exact/logic/bots/agent-import.ts")
      text = text.replace(/\bRAKAZO\b/g, "EXPORT_SOURCE");
    if (file === "apps/exact/logic/settings/general.ts")
      text = text.replaceAll("RAKAZO_PRIVACY", "DEFAULT_PRIVACY");
    if (file === "packages/testkit/src/evals/cases.ts")
      text = text.replaceAll("WHAT_IS_RAKAZO_ASK", "WHAT_IS_SECONDFIRE_ASK");
    text = text.replace(symbols, (word) => (word === "Rakazo" ? "Secondfire" : "secondfire"));
  }
  return text;
}

// The original translation keys (including complete English sentences) must still
// resolve through the reviewed overlay. Package scanners deliberately inject old copy.
const lookup =
  /^(?:packages\/(?:i18n|adapters\/src\/providers\/memory|secondfire)\/|apps\/(?:web\/src|mobile\/(?:app\/|lib\/|components\/)|secondfire\/|desktop\/)|scripts\/checks\/)/;
const registry = /PLUGIN_REGISTRY|registry:|plugin-marketplace|plugin-submissions|plugin-catalog/;
const priorName =
  /[Rr]eplace(?:All)?\(|isSecondfirePilot\(\)|\b(?:oldName|legacy)\b|\/Rakazo[-/*]|Rakazo\.Rakazo|\.AppImage|Electron\/|Recall from this peer|rakazo-shared and IDs/;

// Session metadata, a server error used as a catalog key and the input to the
// publisher's matcher must survive both an upgrade and a rollback.
function display(file, line) {
  if (
    (file.startsWith("packages/auth/src/phone-pairing.") &&
      line.includes("Rakazo Paired Phone: ")) ||
    (file === "packages/core/src/runs/run-error.ts" &&
      line.includes("choose Rakazo credits in Billing.")) ||
    file === "packages/core/src/primitives/secondfire-published-copy.ts"
  )
    return line;
  if (file.startsWith("packages/auth/src/") && /\b(?:say|copy)\("/.test(line)) return line;
  if (
    /^(?:packages\/auth\/src\/(?:locales\/|secondfire-email-change-email\.tsx)|apps\/web\/scripts\/translations-)/.test(
      file,
    )
  ) {
    // Change the localized value, never the English lookup key.
    const key = line.match(/^\s*"(?:[^"\\]|\\.)*":/);
    if (key) return key[0] + line.slice(key[0].length).replace(/\bRakazo\b/g, "Secondfire");
  }
  if (
    /^\s*(?:\/\/|\/\*|\* )/.test(line) &&
    /\/(?:agent-import|plugin-catalog|plugin-marketplace)\.ts$/.test(file) &&
    /\bRakazo(?:'s| export)/.test(line) &&
    !protectedLine.test(line)
  )
    return line.replace(/\bRakazo(?='s| export)/g, "Secondfire");
  // These profiles belong to an existing installation being upgraded in the test.
  if (file.endsWith("/secondfire-desktop/test_identity_state.py")) return line;
  if (!line.includes("Rakazo") || protectedLine.test(line) || priorName.test(line)) return line;
  if (file.includes("secondfire-") && file.includes(".test.")) return line;
  // The selector must follow the renamed test title. Executable paths and
  // application bundle names elsewhere in the workflow remain installed IDs.
  if (
    file === ".github/workflows/desktop-macos-screenshot.yml" &&
    line.trimStart().startsWith("--grep ")
  )
    return display("apps/desktop/e2e/setup.spec.ts", line);
  if (file.startsWith(".github/workflows/") || file.startsWith(".depot/workflows/")) return line;
  if (file.includes("desktop-sso.test.") || file.includes("desktop-sandbox-paths.test."))
    return line;
  if (file === "CHANGELOG.md" || file.startsWith("docs/secondfire/")) return line;
  if (registry.test(line) || registry.test(file)) return line;
  if (
    (file === "apps/desktop/package.json" && /UsageDescription"|"description"/.test(line)) ||
    (file === "apps/desktop/src/setup-renderer/setup.js" && line.includes("const productName =")) ||
    (file === "apps/desktop/src/setup-renderer/setup.test.ts" && !line.includes("MESSAGES[")) ||
    file === "apps/desktop/e2e/setup.spec.ts" ||
    file === "apps/web/src/pages/shell/bots/bot-settings.test.tsx" ||
    (file.startsWith("apps/desktop/src/main/") &&
      /(?:browser-auth|tray-quick-ask|local-stack|native-stack|auto-update|page-app-window)\.test\.ts$/.test(
        file,
      ) &&
      !/Rakazo\.app|Rakazo-\d/.test(line))
  )
    return line.replace(/\bRakazo\b/g, "Secondfire");
  if (
    file.startsWith("apps/desktop/") &&
    /\.(?:test|spec)\.ts$/.test(file) &&
    /bienvenida a |Salir de |respondió en |Descargando |Witaj w |odpowiedziało pod |ברוכים הבאים ל-/.test(
      line,
    )
  )
    return line.replaceAll("Rakazo", "Secondfire");
  if (/^apps\/desktop\/src\/main\/locales\/[\w-]+\.ts$/.test(file)) {
    // Localized values can change independently of the English lookup keys.
    return line.replace(/"[^"]*"(?=,\s*$)/, (value) => value.replaceAll("Rakazo", "Secondfire"));
  }
  const comment = /^\s*(?:\/\/|\/\*|\* |# )/.test(line);
  if (!comment && lookup.test(file) && !file.endsWith(".strings")) return line;
  if (file.startsWith("apps/exact/") || file.startsWith("apps/mobile/plugins/")) return line;
  if (
    /\b(?:X|Sec)-Rakazo-|Rakazo (?:Apps|Safe Storage)|Rakazo\.(?:app|exe)|Rakazo-\d|@Rakazo|Rakazo\.git/i.test(
      line,
    )
  )
    return line;
  return line.replace(/\bRakazo\b/g, "Secondfire");
}

const reviewed = JSON.parse(readFileSync(new URL("./display.json", import.meta.url), "utf8"));
const testFile =
  /\.(?:test(?:-support)?|spec|smoke)\.|\/(?:tests?|e2e|fixtures?|testkit|\.maestro)\/|(?:^|\/)test_/;
// Use the same compiler API as rename-code.mjs, loaded from this checkout only.
// Parsing is lazy: most changes are imports or prose and need no syntax tree.
const script = /\.[cm]?[jt]sx?$/;
// TypeScript 7, used by the phone app, no longer exports the compiler API. The website still
// pins TypeScript 6, which can tell a real comment from a line that only looks like one.
let typescript;
function compilerApi() {
  if (typescript) return typescript;
  const hosts = ["../../../apps/www/package.json", "../../../apps/mobile/package.json"];
  for (const host of hosts) {
    try {
      const ts = createRequire(new URL(host, import.meta.url))("typescript");
      if (typeof ts?.createSourceFile === "function") {
        typescript = ts;
        return ts;
      }
    } catch {
      // Try the next workspace that still ships the compiler API.
    }
  }
  throw new Error(
    "The TypeScript compiler API is missing. The website package must keep TypeScript 6.",
  );
}

function context(file, text) {
  let parsed;
  function syntax() {
    const ts = compilerApi();
    parsed ??= ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    return ts;
  }
  function comment(line, offset) {
    if (!/^\s*(?:\/\/|\/\*|\* |# |<!--)/.test(line)) return false;
    if (script.test(file)) {
      const ts = syntax();
      const range = ts.isInComment(parsed, offset + line.search(/rakazo/i));
      return range && range.end >= offset + line.trimEnd().length;
    }
    // With no parser for these formats, err towards review after any opener
    // that could put this line in quoted text, a here document or a YAML block.
    const before = text.slice(0, offset);
    if (/^\s*# /.test(line)) {
      if (/\.ya?ml$/.test(file)) return !/["'|>]/.test(before);
      if (
        /\.(?:sh|bash|py|env)$|(?:^|\/)(?:Dockerfile|\.env[^/]*|Caddyfile[^/]*)$/.test(file) ||
        /^#!.*\b(?:sh|bash|python3?)\b/.test(text)
      )
        return !/["'`]|<<|\\\r?\n/.test(before);
      return false;
    }
    if (!/\.(?:swift|kt|css|prisma)$/.test(file) || before.includes('"""')) return false;
    if (/^\s*\/\//.test(line)) return !file.endsWith(".css");
    return (
      (/^\s*\/\*/.test(line) ||
        (/^\s*\* /.test(line) && before.lastIndexOf("/*") > before.lastIndexOf("*/"))) &&
      !/\*\/\s*\S/.test(line)
    );
  }
  function quotedSymbol(line, offset) {
    if (!script.test(file)) return true; // JSON export snapshots
    const ts = syntax();
    for (const match of line.matchAll(/rakazo/gi)) {
      const token = ts.getTokenAtPosition(parsed, offset + match.index);
      if (
        ts.isStringLiteralLike(token) ||
        ts.isTemplateLiteralToken(token) ||
        ts.isJsxText(token)
      ) {
        const value = token.getText(parsed);
        if (renameSymbols(file, value) !== value) return true;
      }
    }
    return false;
  }
  return { comment, quotedSymbol };
}

// Inspection returns the exact inputs and outputs, but cannot produce a Git tree.
export function inspectText(file, text) {
  const rows = [];
  if (fixed(file) || !/rakazo/i.test(text)) return { text, rows };
  const { comment, quotedSymbol } = context(file, text);
  const result = text.replace(/^.*rakazo.*$/gim, (line, offset) => {
    if (/copyright|©|SPDX-/i.test(line)) return line;
    const base = source(file, line);
    const renamed = renameSymbols(file, base);
    let next = renamed;
    if (file === "infra/sandboxes/computer/session_hydrate.py")
      return next.replace("<title>rakazo</title>", "<title>Secondfire</title>");
    if (file === "packages/auth/src/email.tsx")
      next = next.replace('secondfireDisplayCopy("rakazo")', 'secondfireDisplayCopy("Secondfire")');
    const changed = display(file, next);
    if (
      !testFile.test(file) &&
      (changed !== next || (renamed !== base && quotedSymbol(line, offset))) &&
      !comment(line, offset)
    )
      rows.push([line.trim(), changed.trim()]);
    return changed;
  });
  const digest = rows.length
    ? `${rows.length} ${createHash("sha256").update(JSON.stringify(rows)).digest("hex")}`
    : undefined;
  const pending = digest && !reviewed[file]?.split(", ").includes(digest);
  return { text: result, rows, digest, pending };
}

export function normalizeText(file, text) {
  const result = inspectText(file, text);
  if (result.pending)
    throw new Error(
      `Unreviewed display rewrite in ${file}. Inspect with --inspect REV before updating display.json.`,
    );
  return result.text;
}
