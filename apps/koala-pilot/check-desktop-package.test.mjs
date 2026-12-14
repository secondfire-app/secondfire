import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { assertNoVisibleRakazo } from "./check-desktop-package.mjs";

const repo = path.resolve(import.meta.dirname, "../..");

async function asarApi() {
  const pnpm = path.join(repo, "node_modules/.pnpm");
  const folder = readdirSync(pnpm).find((name) => name.startsWith("@electron+asar@"));
  if (folder === undefined) throw new Error("Expected @electron/asar in the worktree");
  return import(
    pathToFileURL(path.join(pnpm, folder, "node_modules/@electron/asar/lib/asar.js")).href
  );
}

const messages = {
  "Set up Rakazo": "Set up Koala Team",
  "Welcome to Rakazo": "Welcome to Koala Team",
  "Choose where Rakazo runs.": "Choose where Koala Team runs.",
  "Quit Rakazo": "Quit Koala Team",
  "Change Rakazo Server…": "Change Koala Team server",
};

const page = `<meta name="application-name" content="Koala Team" />`;
const english = Object.values(messages).join("\n");
const setupScript = "template.replace(/\\bRakazo\\b/g, productName)";
const scripts = {
  "dist/page-app.js": english,
  "dist/setup.js": setupScript,
  "dist/page-app-shell.js": "",
  "dist/preload.cjs": "contextBridge.exposeInMainWorld('rakazoDesktop', {})",
  "dist/setup-preload.cjs": "contextBridge.exposeInMainWorld('rakazoSetup', {})",
  "dist/page-app-preload.cjs": "contextBridge.exposeInMainWorld('rakazoPageApp', {})",
};
const speech = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>dev.rakazo.desktop.speech</string>
  <key>CFBundleName</key><string>Koala Team</string>
  <key>NSMicrophoneUsageDescription</key><string>Koala Team uses the microphone.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Koala Team turns speech into text.</string>
</dict></plist>`;

async function pack(dir, files) {
  const src = path.join(dir, "src");
  await mkdir(src, { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(src, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }
  const asar = await asarApi();
  await asar.createPackage(src, path.join(dir, "app.asar"));
}

test("reads a real asar and accepts the setup page, catalogs, and speech prompt", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "koala-visible-"));
  try {
    const italian = { ...messages, "Change Rakazo Server…": "Cambia server di Koala Team" };
    await pack(dir, {
      "koala-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "node_modules/dotenv/lib/main.js": "module.exports = {}",
      "locales/it.json": JSON.stringify(italian),
      "locales/de.json": JSON.stringify({ ...messages, "Open Rakazo": "Rakazo öffnen" }),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assertNoVisibleRakazo(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects the original setup page and a Rakazo permission prompt", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "koala-visible-"));
  try {
    await pack(dir, {
      "setup.html": page,
      "koala-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({
        ...messages,
        "Change Rakazo Server…": "Cambia server di Koala Team",
      }),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assert.rejects(() => assertNoVisibleRakazo(dir), /setup\.html/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "koala-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({
        ...messages,
        "Change Rakazo Server…": "Cambia server di Koala Team",
      }),
    });
    await writeFile(
      path.join(dir, "rakazo-speech"),
      speech.replace("Koala Team uses the microphone.", "Rakazo uses the microphone."),
    );
    await assert.rejects(() => assertNoVisibleRakazo(dir), /Rakazo uses the microphone/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("accepts a catalog key whose value is Koala Team and an internal struct name", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "koala-visible-"));
  try {
    const italian = { ...messages, "Change Rakazo Server…": "Cambia server di Koala Team" };
    await pack(dir, {
      "koala-setup.html": `${page}<h1>Welcome to Rakazo</h1><span>Rakazo</span>`,
      "dist/main.js": `${english}\nconst re = /["']/ const name = rakazoDesktop; "ok"\n"Open Rakazo":"Open Koala Team"\n"RakazoJobLimits"\n"open page in Rakazo"`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
      "locales/de.json": JSON.stringify(messages),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assertNoVisibleRakazo(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a visible catalog value in English or Italian", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "koala-visible-"));
  const italian = { ...messages, "Change Rakazo Server…": "Cambia server di Koala Team" };
  try {
    await pack(dir, {
      "koala-setup.html": page,
      "dist/main.js": `${english}\n"Open Rakazo":"Open Rakazo"`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assert.rejects(() => assertNoVisibleRakazo(dir), /Open Rakazo/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "koala-setup.html": page,
      "dist/main.js": `${english}\nt("Open Rakazo")`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
    });
    await assert.rejects(() => assertNoVisibleRakazo(dir), /Open Rakazo/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "koala-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({ ...italian, "Open Rakazo": "Apri Rakazo" }),
    });
    await assert.rejects(() => assertNoVisibleRakazo(dir), /Apri Rakazo/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
