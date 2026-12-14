import { execFileSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const authorAddresses = /ghcr\.io\/elie222|rakazo\.com|elie222/i;
const visibleName = /rakazo/i;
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
  const match = visibleName.exec(aboutText(entry));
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
  "Set up Koala Team",
  "Welcome to Koala Team",
  "Choose where Koala Team runs.",
  "Quit Koala Team",
  "Change Koala Team server",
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

function assertSetupCatalog(messages, source) {
  for (const key of setupSentences) {
    const value = messages[key];
    if (typeof value !== "string" || /rakazo/i.test(value)) {
      failVisible(value ?? key, source);
    }
  }
  if (source.endsWith("/it.json") && messages["Change Rakazo Server…"] !== "Cambia server di Koala Team") {
    failVisible(messages["Change Rakazo Server…"], source);
  }
}

function assertSetupPage(page, source) {
  if (/rakazo\.example\.com|Rakazo Cloud|mode-cloud/i.test(page)) {
    failVisible("setup page", source);
  }
  if (!page.includes('name="application-name" content="Koala Team"')) {
    failVisible("application name", source);
  }
}

function assertEnglishMessages(sourceText, source) {
  for (const sentence of englishShown) {
    if (!sourceText.includes(sentence)) failVisible(sentence, source);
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
      if (/rakazo/i.test(match[1])) failVisible(match[1], source);
    }
  }
  for (const key of promptKeys) {
    if (!seen.has(key)) failVisible(key, source);
  }
}

// The setup window, the Change server menu, and the dictation permission prompt.
// Locale files keep other original sentences. LICENSE and NOTICE stay unchanged.
export async function assertNoVisibleRakazo(entry) {
  const info = await lstat(entry);
  if (!info.isDirectory()) return;
  const found = { page: false, english: false, italian: false, speech: false };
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
          const desktopMain = /(?:^|\/)dist\/main\.js$/.test(packed.path);
          if (base !== "koala-setup.html" && !desktopMain && !localeCatalog) {
            continue;
          }
          const body = await readAsarFile(file, archive.headerSize, packed);
          const text = body.toString("utf8");
          if (base === "koala-setup.html") {
            assertSetupPage(text, packed.path);
            found.page = true;
          } else if (desktopMain) {
            assertEnglishMessages(text, packed.path);
            found.english = true;
          } else if (localeCatalog) {
            assertSetupCatalog(JSON.parse(text), packed.path);
            if (packed.path.endsWith("/it.json")) found.italian = true;
          }
        }
      } else if (name === "rakazo-speech") {
        assertSpeechPrompt(readFileSync(file), file);
        found.speech = true;
      }
    }
  };
  await walk(entry);
  if (!found.page || !found.english || !found.italian || !found.speech) {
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
    await assertNoVisibleRakazo(entry);
    console.log(`No original author addresses in ${entry}`);
    console.log(`No rakazo in Info.plist or About strings in ${entry}`);
    console.log(`No rakazo in the setup window, server menu, or speech prompt in ${entry}`);
  }
}
