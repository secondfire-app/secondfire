// Positive rules only. Unknown protocol, storage and deployment names fail review in
// the reference check instead of being silently migrated by a nightly import.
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
  if (/\.[cm]?[jt]sx?$/.test(file) || file.endsWith("no-unreferenced-exports.baseline.json")) {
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

function display(file, line) {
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

export function normalizeText(file, text) {
  if (fixed(file) || !/rakazo/i.test(text)) return text;
  return text.replace(/^.*rakazo.*$/gim, (line) => {
    if (/copyright|©|SPDX-/i.test(line)) return line;
    const next = source(file, line);
    if (file === "infra/sandboxes/computer/session_hydrate.py")
      return next.replace("<title>rakazo</title>", "<title>Secondfire</title>");
    if (file === "packages/auth/src/email.tsx")
      return display(
        file,
        next.replace('secondfireDisplayCopy("rakazo")', 'secondfireDisplayCopy("Secondfire")'),
      );
    return display(file, next);
  });
}
