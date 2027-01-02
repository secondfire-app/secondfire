import { execFileSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const authorAddresses = /ghcr\.io\/elie222|rakazo\.com|elie222/i;
const visibleName = /rakazo|Koala Team|\bPixel\b/i;
const aboutFile = /^(Info\.plist|InfoPlist\.strings|Credits\.(rtf|html))$/;
const overlap = "ghcr.io/elie222".length - 1;

export function assertNoAuthorAddressIn(value, source) {
  const match = authorAddresses.exec(value);
  if (match) throw new Error(`Original author address "${match[0]}" in ${source}`);
}

function aboutText(file) {
  try {
    return execFileSync("plutil", ["-convert", "xml1", "-o", "-", file], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    return readFileSync(file, "utf8");
  }
}

// Info.plist, localized InfoPlist.strings, and Credits are what the About window shows.
// LICENSE and NOTICE keep the original attribution and are not part of this scan.
export async function assertNoRakazoInAbout(entry) {
  const info = await lstat(entry);
  if (info.isDirectory()) {
    const base = path.basename(entry);
    if (base === "LICENSE" || base === "NOTICE") return;
    for (const name of await readdir(entry)) {
      if (name === "LICENSE" || name === "NOTICE") continue;
      await assertNoRakazoInAbout(path.join(entry, name));
    }
    return;
  }
  if (!aboutFile.test(path.basename(entry))) return;
  const text = aboutText(entry);
  const match = visibleName.exec(text);
  if (match) throw new Error(`Visible name "${match[0]}" in ${entry}`);
}

const setupSentences = [
  "Set up Rakazo",
  "Welcome to Rakazo",
  "Choose where Rakazo runs.",
  "Quit Rakazo",
  "Change Rakazo Server…",
];
const englishShown = [
  "Set up Secondfire",
  "Welcome to Secondfire",
  "Choose where Secondfire runs.",
  "Quit Secondfire",
  "Change Secondfire server…",
];
const promptKeys = [
  "CFBundleName",
  "NSMicrophoneUsageDescription",
  "NSSpeechRecognitionUsageDescription",
];

function failVisible(match, source) {
  throw new Error(`Visible name "${match}" in ${source}`);
}

async function readAsarFile(archive, headerSize, entry) {
  const handle = await open(archive, "r");
  try {
    const data = Buffer.alloc(entry.size);
    await handle.read(data, 0, entry.size, headerSize + entry.offset);
    return data;
  } finally {
    await handle.close();
  }
}

async function asarFiles(archive) {
  const handle = await open(archive, "r");
  try {
    const sizeBuf = Buffer.alloc(8);
    if ((await handle.read(sizeBuf, 0, 8, 0)).bytesRead !== 8) {
      throw new Error(`Unable to read the package header in ${archive}`);
    }
    const jsonSize = sizeBuf.readUInt32LE(4);
    const headerBuf = Buffer.alloc(jsonSize);
    if ((await handle.read(headerBuf, 0, jsonSize, 8)).bytesRead !== jsonSize) {
      throw new Error(`Unable to read the package header in ${archive}`);
    }
    const payloadSize = headerBuf.readUInt32LE(0);
    const jsonLength = headerBuf.readUInt32LE(4);
    if (payloadSize + 4 > headerBuf.length || jsonLength + 8 > headerBuf.length) {
      throw new Error(`Unable to read the package header in ${archive}`);
    }
    const header = JSON.parse(headerBuf.subarray(8, 8 + jsonLength).toString("utf8"));
    const files = [];
    const walk = (node, name) => {
      if (node.files) {
        for (const [child, value] of Object.entries(node.files)) {
          walk(value, name ? `${name}/${child}` : child);
        }
        return;
      }
      if (node.unpacked === true || typeof node.offset !== "string") return;
      files.push({ path: name, offset: Number(node.offset), size: node.size });
    };
    walk(header, "");
    return { headerSize: jsonSize + 8, files };
  } finally {
    await handle.close();
  }
}

function assertNotLegacyMacUpdateChannel(rawUrl) {
  const parsed = new URL(rawUrl);
  const pathname = parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`;
  if (parsed.hostname.toLowerCase() === "secondfire.app" && pathname === "/downloads/desktop/") {
    throw new Error(
      "Legacy desktop update channel in app-update.yml; use https://secondfire.app/downloads/desktop/secondfire/",
    );
  }
}

/** A Mac build without its feed never offers «Aggiorna», so the owner would need a new DMG. */
export function assertMacUpdateFeed(bundle) {
  const file = path.join(bundle, "Contents", "Resources", "app-update.yml");
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`Missing app-update.yml in ${bundle}: set SECONDFIRE_DESKTOP_UPDATE_URL.`);
  }
  const url = /^\s*url:\s*["']?([^\s"']+)["']?\s*$/m.exec(text)?.[1];
  if (!/^\s*provider:\s*generic\s*$/m.test(text) || !url?.startsWith("https://")) {
    throw new Error(`app-update.yml in ${bundle} must name a generic HTTPS feed.`);
  }
  assertNotLegacyMacUpdateChannel(url);
}

// Reject the legacy 0.40.0 root update channel so app.secondfire.desktop never mixes feeds.
export async function assertMacUpdateChannel(bundle) {
  const file = path.join(bundle, "Contents", "Resources", "app-update.yml");
  let yml;
  try {
    yml = readFileSync(file, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") return;
    throw error;
  }
  const match = /^\s*url:\s*["']?([^\s"']+)["']?\s*$/m.exec(yml);
  if (!match) return;
  assertNotLegacyMacUpdateChannel(match[1]);
}

// Electron applies the packaged productName before choosing userData and the Keychain service.
export async function assertMacProfile(bundle) {
  const file = path.join(bundle, "Contents", "Resources", "app.asar");
  const { files, headerSize } = await asarFiles(file);
  const manifest = files.find((entry) => entry.path === "package.json");
  if (!manifest) throw new Error("Missing packaged package.json");
  const metadata = JSON.parse((await readAsarFile(file, headerSize, manifest)).toString("utf8"));
  if (metadata.productName !== "Secondfire") {
    throw new Error("Expected Secondfire as the packaged Mac productName");
  }
}

function assertSetupCatalog(messages, source) {
  for (const key of setupSentences) {
    const value = messages[key];
    if (typeof value !== "string" || visibleName.test(value)) {
      failVisible(value ?? key, source);
    }
  }
  if (
    source.endsWith("/it.json") &&
    messages["Change Rakazo Server…"] !== "Cambia server di Secondfire…"
  ) {
    failVisible(messages["Change Rakazo Server…"], source);
  }
}

function assertSetupPage(page, source) {
  if (/rakazo\.example\.com|Rakazo Cloud|mode-cloud/i.test(page)) {
    failVisible("setup page", source);
  }
  if (!page.includes('name="application-name" content="Secondfire"')) {
    failVisible("application name", source);
  }
}

function assertEnglishMessages(sourceText, source) {
  for (const sentence of englishShown) {
    if (!sourceText.includes(sentence)) failVisible(sentence, source);
  }
}

// Lookup ids and internal names. A capital product sentence is not in this set.
// compat-shim(after v0.40.0): keep legacy keychain service allowed while Mac profile migration reads it.
const invisibleExact = new Set(["open page in Rakazo", "Koala Team Safe Storage"]);

function previousCodeChar(source, index) {
  for (let i = index - 1; i >= 0; i--) {
    const ch = source[i];
    if (ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r") return ch;
  }
  return "";
}

function canBeRegex(source, index) {
  const ch = previousCodeChar(source, index);
  return ch !== "" && !/[A-Za-z0-9_$)\]}]/.test(ch) ? true : ch === "";
}

function skipRegex(source, index) {
  let inClass = false;
  for (let i = index + 1; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "\n") return -1;
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) return i;
  }
  return -1;
}

function readQuoted(source, index) {
  const quote = source[index];
  let value = "";
  for (let i = index + 1; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      const next = source[i + 1];
      if (next === undefined) return null;
      value += next === "n" ? "\n" : next === "t" ? "\t" : next;
      i += 1;
      continue;
    }
    if (ch === "\n") return null;
    if (ch === quote) return { value, start: index, end: i };
    value += ch;
  }
  return null;
}

// Static pieces of one template. Code inside ${} is scanned on its own.
function readTemplate(source, index) {
  const parts = [];
  let value = "";
  const inners = [];
  for (let i = index + 1; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      const next = source[i + 1];
      if (next === undefined) return null;
      value += next;
      i += 1;
      continue;
    }
    if (ch === "`") {
      parts.push({ value, start: index, end: i });
      return { parts, inners, end: i };
    }
    if (ch === "$" && source[i + 1] === "{") {
      const inner = skipCode(source, i + 2);
      if (inner < 0) return null;
      parts.push({ value, start: index, end: i });
      inners.push([i + 2, inner]);
      value = "";
      i = inner;
      continue;
    }
    value += ch;
  }
  return null;
}

function skipCode(source, index) {
  let depth = 1;
  for (let i = index; i < source.length; i++) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "/") {
      const line = source.indexOf("\n", i);
      i = line < 0 ? source.length : line;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quoted = readQuoted(source, i);
      if (quoted) {
        i = quoted.end;
        continue;
      }
    }
    if (ch === "`") {
      const template = readTemplate(source, i);
      if (template) {
        i = template.end;
        continue;
      }
    }
    if (ch === "/" && canBeRegex(source, i)) {
      const end = skipRegex(source, i);
      if (end > i) {
        i = end;
        continue;
      }
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function stringSpans(source) {
  const spans = [];
  const visit = (from, to) => {
    for (let i = from; i < to; i++) {
      const ch = source[i];
      if (ch === "/" && source[i + 1] === "/") {
        const line = source.indexOf("\n", i);
        i = line < 0 ? to : Math.min(line, to);
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        const end = source.indexOf("*/", i + 2);
        i = end < 0 ? to : Math.min(end + 1, to);
        continue;
      }
      if (ch === "'" || ch === '"') {
        const quoted = readQuoted(source, i);
        if (quoted && quoted.end < to) {
          spans.push(quoted);
          i = quoted.end;
          continue;
        }
      }
      if (ch === "`") {
        const template = readTemplate(source, i);
        if (template && template.end < to) {
          for (const part of template.parts) {
            if (part.value) spans.push(part);
          }
          for (const [innerFrom, innerTo] of template.inners) visit(innerFrom, innerTo);
          i = template.end;
          continue;
        }
      }
      if (ch === "/" && canBeRegex(source, i)) {
        const end = skipRegex(source, i);
        if (end > i && end < to) {
          i = end;
        }
      }
    }
  };
  visit(0, source.length);
  return spans;
}

function pairValues(source, spans) {
  const values = new Map();
  for (let index = 0; index < spans.length - 1; index++) {
    const between = source.slice(spans[index].end + 1, spans[index + 1].start);
    if (!/^\s*:\s*$/.test(between)) continue;
    const key = spans[index].value;
    const list = values.get(key) ?? [];
    list.push(spans[index + 1].value);
    values.set(key, list);
  }
  return values;
}

function invisibleLiteral(value) {
  if (invisibleExact.has(value)) return true;
  if (/^RAKAZO_[A-Z0-9_]*$/.test(value)) return true;
  if (/^SecondfireJob[A-Za-z]+$/.test(value)) return true;
  if (/^RakazoPage(?:\.[A-Za-z]+)?$/.test(value)) return true;
  if (/example|https?:/i.test(value) || /\s/.test(value)) return false;
  if (/^rakazo\.?$/i.test(value)) return false;
  if (/^Rakazo[:\-/]/.test(value) || /\/Rakazo/.test(value)) return false;
  if (/^Rakazo(?!Job|Page)/.test(value)) return false;
  return /^[A-Za-z0-9_.:@[\]/*+-]+$/.test(value);
}

function catalogValueClean(value, values) {
  const list = values.get(value);
  return list !== undefined && list.every((item) => !/rakazo/i.test(item));
}

function skippedCatalogSpan(source, span, next, values) {
  if (!catalogValueClean(span.value, values)) return false;
  if (next) {
    const between = source.slice(span.end + 1, next.start);
    const prev = previousCodeChar(source, span.start);
    if (/^\s*:\s*$/.test(between) && (prev === "{" || prev === ",")) return true;
  }
  const lead = source.slice(Math.max(0, span.start - 16), span.start);
  return /(?:^|[^A-Za-z0-9_$.])t\s*\(\s*$/.test(lead);
}

function bareServiceName(source, span) {
  if (span.value !== "rakazo") return false;
  const lead = source.slice(Math.max(0, span.start - 80), span.start);
  if (/(?:^|[^A-Za-z0-9_])["']?(?:service|name)["']?\s*:\s*$/i.test(lead)) return true;
  if (/[A-Z0-9_]{2,}\s*=\s*$/.test(lead)) return true;
  if (/\.avatarSet\s*===\s*$/.test(lead)) return true;
  if (/function isReservedBotEmailName\(name\)\s*\{\s*return name\.startsWith\(\s*$/.test(lead))
    return true;
  const prev = previousCodeChar(source, span.start);
  return prev === "," || prev === "[";
}

const identChar = /[A-Za-z0-9_.:@[\]/-]/;

// A long script or query can mention an internal id. Judge each mention, not the whole literal.
function rakazoPieces(value) {
  const pieces = [];
  const pattern = new RegExp(visibleName, "gi");
  let match = pattern.exec(value);
  while (match) {
    let start = match.index;
    let end = match.index + match[0].length;
    const attached =
      (start > 0 && identChar.test(value[start - 1])) ||
      (end < value.length && identChar.test(value[end]));
    if (attached) {
      while (start > 0 && identChar.test(value[start - 1])) start -= 1;
      while (end < value.length && identChar.test(value[end])) end += 1;
    } else {
      while (start > 0 && value[start - 1] !== "\n" && match.index - start < 240) start -= 1;
      while (end < value.length && value[end] !== "\n" && end - match.index < 240) end += 1;
    }
    pieces.push(value.slice(start, end).trim());
    match = pattern.exec(value);
  }
  return pieces;
}

function hiddenPiece(piece, source, span, rewriteSetup) {
  if (piece === "rakazo" && bareServiceName(source, span)) return true;
  // The event reducer matches this persisted error code. It never labels a menu item.
  if (
    piece === span.value &&
    piece.startsWith("Connect your own API key in Models or choose ") &&
    piece.endsWith(" credits in Billing.") &&
    /\bHOSTED_MODEL_CREDITS_REQUIRED_ERROR\s*=\s*$/.test(
      source.slice(Math.max(0, span.start - 64), span.start),
    )
  )
    return true;
  if (invisibleLiteral(piece)) return true;
  if (/^\s*(\/\/|\/\*|\*)/.test(piece)) return true;
  return (
    rewriteSetup &&
    source.includes("\\bRakazo\\b") &&
    !/rakazo/i.test(piece.replace(/\bRakazo\b/g, "Secondfire"))
  );
}

/** English and Italian script text. `rewriteSetup` allows the setup page's source keys. */
export function visibleRakazoProblems(source, rewriteSetup = false) {
  const spans = stringSpans(source);
  const values = pairValues(source, spans);
  const problems = [];
  const seen = new Set();
  for (let index = 0; index < spans.length; index++) {
    const span = spans[index];
    if (
      !visibleName.test(span.value) ||
      skippedCatalogSpan(source, span, spans[index + 1], values)
    ) {
      continue;
    }
    for (const piece of rakazoPieces(span.value)) {
      if (seen.has(piece) || hiddenPiece(piece, source, span, rewriteSetup)) continue;
      seen.add(piece);
      problems.push(piece);
    }
  }
  return problems;
}

const htmlSourceKeys = [
  "Set up Rakazo",
  "Quit Rakazo",
  "Welcome to Rakazo",
  "Choose where Rakazo runs.",
];

function assertSetupHtml(page, source, rewrites) {
  assertSetupPage(page, source);
  let rest = page;
  if (rewrites) {
    for (const key of htmlSourceKeys) rest = rest.split(key).join("");
    rest = rest.replace(/>Rakazo</g, "><");
  }
  if (/rakazo/i.test(rest)) failVisible("setup html", source);
}

function assertScript(text, source, rewriteSetup) {
  if (source.endsWith(".html")) {
    const match = visibleName.exec(text);
    if (match) failVisible(match[0], source);
    return;
  }
  const problems = visibleRakazoProblems(text, rewriteSetup);
  if (problems.length > 0) failVisible(problems[0], source);
}

function assertItalianCatalog(messages, source) {
  assertSetupCatalog(messages, source);
  for (const value of Object.values(messages)) {
    if (typeof value === "string" && visibleName.test(value)) failVisible(value, source);
  }
}

function assertSpeechPrompt(binary, source) {
  const text = binary.toString("latin1");
  const plists = text.match(/<plist[\s\S]*?<\/plist>/g) ?? [];
  if (plists.length === 0) failVisible("speech prompt", source);
  const seen = new Set();
  for (const plist of plists) {
    for (const key of promptKeys) {
      const match = new RegExp(`<key>${key}</key>\\s*<string>([\\s\\S]*?)</string>`).exec(plist);
      if (!match) continue;
      seen.add(key);
      if (visibleName.test(match[1])) failVisible(match[1], source);
    }
  }
  for (const key of promptKeys) {
    if (!seen.has(key)) failVisible(key, source);
  }
}

const packagedScripts = {
  "dist/main.js": false,
  "dist/main-shared.js": false,
  "dist/mini-chat.js": false,
  "dist/page-app.js": false,
  "dist/launch.js": false,
  "dist/point-overlay.js": false,
  "dist/point-overlay.html": false,
  "dist/point-overlay-preload.cjs": false,
  "dist/setup.js": true,
  "dist/page-app-shell.js": false,
  "dist/page-app-shell.html": false,
  "dist/preload.cjs": false,
  "dist/setup-preload.cjs": false,
  "dist/page-app-preload.cjs": false,
};

// English and Italian catalog values, the setup page, and the dictation prompt.
// A Secondfire package ships no other language file. LICENSE and NOTICE stay unchanged.
export async function assertDesktopBrand(entry, platform = "darwin") {
  const info = await lstat(entry);
  if (!info.isDirectory()) return;
  const found = {
    page: null,
    scripts: new Map(),
    italian: false,
    speech: false,
    setupRewrites: false,
  };
  const walk = async (directory) => {
    for (const name of await readdir(directory)) {
      const file = path.join(directory, name);
      const stat = await lstat(file);
      if (stat.isDirectory()) {
        if (name === "LICENSE" || name === "NOTICE") continue;
        await walk(file);
        continue;
      }
      if (name === "app.asar") {
        const archive = await asarFiles(file);
        for (const packed of archive.files) {
          const base = path.posix.basename(packed.path);
          if (base === "setup.html") failVisible("setup.html", packed.path);
          const localeCatalog = /(?:^|\/)locales\/[a-z]{2}(?:-[A-Z]{2})?\.json$/.test(packed.path);
          const script = Object.keys(packagedScripts).find((item) => packed.path.endsWith(item));
          if (base !== "secondfire-setup.html" && script === undefined && !localeCatalog) continue;
          const text = (await readAsarFile(file, archive.headerSize, packed)).toString("utf8");
          if (base === "secondfire-setup.html") found.page = { text, source: packed.path };
          else if (script !== undefined) {
            found.scripts.set(script, { text, source: packed.path });
            if (script === "dist/setup.js" && text.includes("\\bRakazo\\b"))
              found.setupRewrites = true;
          } else if (localeCatalog) {
            const messages = JSON.parse(text);
            if (!packed.path.endsWith("/it.json")) failVisible(packed.path, packed.path);
            assertItalianCatalog(messages, packed.path);
            found.italian = true;
          }
        }
      } else if (name === "rakazo-speech") {
        assertSpeechPrompt(readFileSync(file), file);
        found.speech = true;
      }
    }
  };
  await walk(entry);
  if (found.page) assertSetupHtml(found.page.text, found.page.source, found.setupRewrites);
  const shared = found.scripts.get("dist/main-shared.js");
  if (shared) assertEnglishMessages(shared.text, shared.source);
  for (const [script, rewriteSetup] of Object.entries(packagedScripts)) {
    const packed = found.scripts.get(script);
    if (!packed) continue;
    // Only the two entry points importing the shared catalog can use its translation keys.
    const usesShared =
      (script === "dist/main.js" || script === "dist/mini-chat.js") &&
      /from\s*"\.\/main-shared\.js"/.test(packed.text);
    const text = usesShared && shared ? `${shared.text}\n${packed.text}` : packed.text;
    assertScript(text, packed.source, rewriteSetup && found.setupRewrites);
  }
  if (
    !found.page ||
    !found.italian ||
    (platform === "darwin" && !found.speech) || // SECONDFIRE: freefall-engine
    Object.keys(packagedScripts).some((script) => !found.scripts.has(script))
  ) {
    throw new Error(`Visible setup text was not packaged in ${entry}`);
  }
}

// ASAR file contents are stored uncompressed. Scan them along with unpacked resources.
export async function assertNoAuthorAddresses(entry) {
  const info = await lstat(entry);
  if (info.isDirectory()) {
    for (const name of await readdir(entry)) {
      await assertNoAuthorAddresses(path.join(entry, name));
    }
  } else if (info.isFile()) {
    let tail = "";
    for await (const chunk of createReadStream(entry, { encoding: "latin1" })) {
      const sample = tail + chunk;
      assertNoAuthorAddressIn(sample, entry);
      tail = sample.slice(-overlap);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const entries = process.argv.slice(2);
  if (entries.length === 0) throw new Error("Provide the desktop bundle or mounted app path.");
  for (const entry of entries) {
    await assertNoAuthorAddresses(entry);
    await assertNoRakazoInAbout(entry);
    await assertDesktopBrand(entry);
    if (entry.endsWith(".app")) assertMacUpdateFeed(entry);
    await assertMacUpdateChannel(entry);
    console.log(`No original author addresses in ${entry}`);
    console.log(`No rakazo in Info.plist or About strings in ${entry}`);
    console.log(`No visible rakazo in the English or Italian desktop catalogs in ${entry}`);
  }
}
