import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  assertDesktopBrand,
  assertMacProfile,
  assertMacUpdateChannel,
  assertMacUpdateFeed,
  assertNoRakazoInAbout,
  visibleRakazoProblems,
} from "./check-desktop-package.mjs";
import { assertMacExecutables, labelMacHelpers, localizeMacName } from "./mac-display-names.mjs";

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
  "Set up Rakazo": "Set up Secondfire",
  "Welcome to Rakazo": "Welcome to Secondfire",
  "Choose where Rakazo runs.": "Choose where Secondfire runs.",
  "Quit Rakazo": "Quit Secondfire",
  "Change Rakazo Server…": "Change Secondfire server…",
};

const setupItalian = { ...messages, "Change Rakazo Server…": "Cambia server di Secondfire…" };
const page = `<meta name="application-name" content="Secondfire" />`;
const english = Object.values(messages).join("\n");
const setupScript = "template.replace(/\\bRakazo\\b/g, productName)";
const scripts = {
  "dist/main-shared.js": english,
  "dist/mini-chat.js": 'import { t } from "./main-shared.js";',
  "dist/page-app.js": english,
  "dist/launch.js": "enableCompileCache()",
  "dist/point-overlay.js": "",
  "dist/point-overlay.html": "",
  "dist/point-overlay-preload.cjs": "",
  "dist/setup.js": setupScript,
  "dist/page-app-shell.js": "",
  "dist/page-app-shell.html": "<!doctype html><title>Secondfire</title>",
  "dist/preload.cjs": "contextBridge.exposeInMainWorld('rakazoDesktop', {})",
  "dist/setup-preload.cjs": "contextBridge.exposeInMainWorld('rakazoSetup', {})",
  "dist/page-app-preload.cjs": "contextBridge.exposeInMainWorld('rakazoPageApp', {})",
};
const speech = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>dev.rakazo.desktop.speech</string>
  <key>CFBundleName</key><string>Secondfire</string>
  <key>NSMicrophoneUsageDescription</key><string>Secondfire uses the microphone.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Secondfire turns speech into text.</string>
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

test("checks the app's own profile name even when a dependency still has the old name", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pixel-profile-"));
  try {
    for (const productName of ["Secondfire", "Koala Team"]) {
      const bundle = path.join(dir, productName, "Secondfire.app");
      await pack(path.join(bundle, "Contents", "Resources"), {
        "node_modules/example/package.json": JSON.stringify({ productName: "Koala Team" }),
        "package.json": JSON.stringify({ productName }),
      });
      if (productName === "Koala Team")
        await assert.rejects(assertMacProfile(bundle), /productName/);
      else await assertMacProfile(bundle);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("reads a real asar and accepts the setup page, catalogs, and speech prompt", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-visible-"));
  try {
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": 'import { t } from "./main-shared.js";',
      ...scripts,
      "node_modules/dotenv/lib/main.js": "module.exports = {}",
      "locales/it.json": JSON.stringify(setupItalian),
    });
    // SECONDFIRE: freefall-engine
    for (const platform of ["linux", "win32"]) await assertDesktopBrand(dir, platform);
    await assert.rejects(() => assertDesktopBrand(dir, "darwin"), /not packaged/);
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assertDesktopBrand(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("checks shared desktop translations and rejects visible keys in the menu chat", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-split-"));
  const key = JSON.stringify(Object.keys(messages)[0]);
  const files = {
    ...scripts,
    "secondfire-setup.html": page,
    "dist/main.js": english,
    "dist/main-shared.js": JSON.stringify(messages),
    "locales/it.json": JSON.stringify(setupItalian),
  };
  try {
    const chat = scripts["dist/mini-chat.js"];
    for (const statement of [chat, 'import{t}from"./main-shared.js";']) {
      await pack(dir, { ...files, "dist/mini-chat.js": `${statement} t(${key})` });
      await assertDesktopBrand(dir, "linux");
    }
    await pack(dir, { ...files, "dist/mini-chat.js": `${chat} setTitle(${key})` });
    await assert.rejects(() => assertDesktopBrand(dir, "linux"), /mini-chat\.js/);
    await pack(dir, { ...files, "dist/main-shared.js": "" });
    await assert.rejects(() => assertDesktopBrand(dir, "linux"), /main-shared\.js/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects the original setup page and a Rakazo permission prompt", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-visible-"));
  try {
    await pack(dir, {
      "setup.html": page,
      "secondfire-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({
        ...messages,
        "Change Rakazo Server…": "Cambia server di Secondfire…",
      }),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assert.rejects(() => assertDesktopBrand(dir), /setup\.html/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({
        ...messages,
        "Change Rakazo Server…": "Cambia server di Secondfire…",
      }),
    });
    await writeFile(
      path.join(dir, "rakazo-speech"),
      speech.replace("Secondfire uses the microphone.", "Rakazo uses the microphone."),
    );
    await assert.rejects(() => assertDesktopBrand(dir), /Rakazo uses the microphone/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("accepts a catalog key whose value is Secondfire and an internal struct name", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-visible-"));
  try {
    const italian = { ...messages, "Change Rakazo Server…": "Cambia server di Secondfire…" };
    await pack(dir, {
      "secondfire-setup.html": `${page}<h1>Welcome to Rakazo</h1><span>Rakazo</span>`,
      "dist/main.js": `${english}\nconst re = /["']/ const name = rakazoDesktop; "ok"\n{"Open Rakazo":"Open Secondfire"}\n"SecondfireJobLimits"\n"open page in Rakazo"`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assertDesktopBrand(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a visible catalog value in English or Italian", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-visible-"));
  const italian = { ...messages, "Change Rakazo Server…": "Cambia server di Secondfire…" };
  try {
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": `${english}\n"Open Rakazo":"Open Rakazo"`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
    });
    await writeFile(path.join(dir, "rakazo-speech"), speech);
    await assert.rejects(() => assertDesktopBrand(dir), /Open Rakazo/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": `${english}\nt("Open Rakazo")`,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
    });
    await assert.rejects(() => assertDesktopBrand(dir), /Open Rakazo/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify({ ...italian, "Open Rakazo": "Apri Rakazo" }),
    });
    await assert.rejects(() => assertDesktopBrand(dir), /Apri Rakazo/);
    await rm(path.join(dir, "src"), { recursive: true, force: true });
    await pack(dir, {
      "secondfire-setup.html": page,
      "dist/main.js": english,
      ...scripts,
      "locales/it.json": JSON.stringify(italian),
      "locales/de.json": JSON.stringify({ ...messages, "Open Rakazo": "Rakazo öffnen" }),
    });
    await assert.rejects(() => assertDesktopBrand(dir), /de\.json/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects product words a long token or a colon pair used to hide", () => {
  const samples = [
    '"Koala Team is ready"',
    '"Open Pixel"',
    '"Rakazo: connection failed"',
    '"Rakazo-Desktop is ready"',
    '"Koala/Rakazo mode"',
    '"Visit https://rakazo.example.com for help"',
    'setTitle("rakazo")',
    '{"Rakazo":"Secondfire"} cond ? "Rakazo" : "Secondfire"',
    '{"Open Rakazo":"Open Secondfire"} tray.setToolTip("Open Rakazo")',
  ];
  for (const sample of samples) {
    assert.ok(visibleRakazoProblems(sample).length > 0, sample);
  }
});

test("keeps a catalog key, a translate call, and an internal id", () => {
  const sample =
    '{"Open Rakazo":"Open Secondfire"} t("Open Rakazo") "SecondfireJobLimits" "RakazoPage.mount" "open page in Rakazo" "rakazoDesktop" service: "rakazo" NATIVE_OWNER = "rakazo" _enum2(["organic", "rakazo"])';
  assert.deepEqual(visibleRakazoProblems(sample), []);
});

test("keeps the installed app path and makes the renamed renderer helper discoverable", {
  skip: process.platform !== "darwin",
}, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pixel-helper-"));
  try {
    const name = "Koala Team Helper (Renderer)";
    const contents = path.join(
      dir,
      "Koala Team.app",
      "Contents",
      "Frameworks",
      `${name}.app`,
      "Contents",
    );
    const file = path.join(contents, "Info.plist");
    await mkdir(path.join(contents, "MacOS"), { recursive: true });
    await writeFile(path.join(contents, "MacOS", name), "renderer");
    await writeFile(
      file,
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>${name}</string>
  <key>CFBundleDisplayName</key><string>${name}</string>
</dict></plist>`,
    );
    await assert.rejects(() => assertNoRakazoInAbout(file), /Koala Team/);
    await labelMacHelpers(dir, "Koala Team", "Secondfire");
    const updated = contents.replace(name, "Secondfire Helper (Renderer)");
    await assertNoRakazoInAbout(updated);
    assert.equal(
      await readFile(path.join(updated, "MacOS", "Secondfire Helper (Renderer)"), "utf8"),
      "renderer",
    );
    const plist = await readFile(path.join(updated, "Info.plist"), "utf8");
    assert.equal(plist.match(/<string>Secondfire Helper \(Renderer\)<\/string>/g)?.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects a ShipIt rename or a missing Electron helper after packaging", {
  skip: process.platform !== "darwin",
}, async () => {
  const bundle = await mkdtemp(path.join(tmpdir(), "pixel-paths-"));
  const contents = path.join(bundle, "Contents");
  async function executable(directory, name) {
    await mkdir(path.join(directory, "MacOS"), { recursive: true });
    await writeFile(
      path.join(directory, "Info.plist"),
      JSON.stringify({
        CFBundleName: "Secondfire",
        CFBundleExecutable: name,
      }),
    );
    await writeFile(path.join(directory, "MacOS", name), "", { mode: 0o755 });
  }
  try {
    await executable(contents, "Koala Team");
    await assert.rejects(assertMacExecutables(bundle), /CFBundleExecutable/);
    await executable(contents, "Secondfire");
    for (const name of [
      "Secondfire Helper",
      "Secondfire Helper (GPU)",
      "Secondfire Helper (Plugin)",
      "Secondfire Helper (Renderer)",
    ]) {
      await executable(path.join(contents, "Frameworks", `${name}.app`, "Contents"), name);
    }
    await assertMacExecutables(bundle);
    await rm(
      path.join(
        contents,
        "Frameworks",
        "Secondfire Helper.app",
        "Contents",
        "MacOS",
        "Secondfire Helper",
      ),
    );
    await assert.rejects(assertMacExecutables(bundle), /Secondfire Helper/);
  } finally {
    await rm(bundle, { recursive: true, force: true });
  }
});

test("localizes every shipped Mac locale without losing the Italian permissions", async () => {
  const bundle = await mkdtemp(path.join(tmpdir(), "pixel-locales-"));
  try {
    const resources = path.join(bundle, "Contents", "Resources");
    const italian = path.join(resources, "it.lproj", "InfoPlist.strings");
    const permission = '"NSMicrophoneUsageDescription" = "Prova";';
    for (const tag of ["it", "en", "en_GB"]) {
      await mkdir(path.join(resources, `${tag}.lproj`), { recursive: true });
    }
    await writeFile(italian, permission);
    await localizeMacName(bundle, "Secondfire");
    assert.ok((await readFile(italian, "utf8")).startsWith(permission));
    for (const tag of ["it", "en", "en_GB"]) {
      const file = path.join(resources, `${tag}.lproj`, "InfoPlist.strings");
      const data = await readFile(file, "utf8");
      assert.ok(data.includes('"CFBundleName" = "Secondfire";'));
      assert.ok(data.includes('"CFBundleDisplayName" = "Secondfire";'));
    }
  } finally {
    await rm(bundle, { recursive: true, force: true });
  }
});

test("rejects a Mac bundle without a valid HTTPS update feed on the dedicated channel", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "secondfire-feed-"));
  try {
    const bundle = path.join(dir, "Secondfire.app");
    const resources = path.join(bundle, "Contents", "Resources");
    await mkdir(resources, { recursive: true });
    assert.throws(() => assertMacUpdateFeed(bundle), /Missing app-update\.yml/);
    const feed = path.join(resources, "app-update.yml");
    await writeFile(feed, "provider: generic\nurl: http://example.test/\n");
    assert.throws(() => assertMacUpdateFeed(bundle), /HTTPS feed/);
    await writeFile(feed, "provider: generic\nurl: https://secondfire.app/downloads/desktop/\n");
    assert.throws(() => assertMacUpdateFeed(bundle), /Legacy desktop update channel/);
    await writeFile(
      feed,
      "provider: generic\nurl: https://secondfire.app/downloads/desktop/secondfire/\n",
    );
    assertMacUpdateFeed(bundle);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects the legacy Mac update channel and accepts the dedicated secondfire channel", async () => {
  const bundle = await mkdtemp(path.join(tmpdir(), "secondfire-channel-"));
  try {
    const resources = path.join(bundle, "Contents", "Resources");
    await mkdir(resources, { recursive: true });
    await assertMacUpdateChannel(bundle);
    const updateYml = path.join(resources, "app-update.yml");
    await writeFile(
      updateYml,
      "provider: generic\nurl: https://secondfire.app/downloads/desktop/\n",
    );
    await assert.rejects(
      assertMacUpdateChannel(bundle),
      /Legacy desktop update channel in app-update\.yml/,
    );
    await writeFile(
      updateYml,
      "provider: generic\nurl: https://secondfire.app/downloads/desktop/secondfire/\n",
    );
    await assertMacUpdateChannel(bundle);
  } finally {
    await rm(bundle, { recursive: true, force: true });
  }
});

test("signed Mac builds default to the dedicated secondfire update channel without env vars", () => {
  const builderUrl = pathToFileURL(path.join(import.meta.dirname, "electron-builder.mjs")).href;
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import m from ${JSON.stringify(builderUrl)}; console.log(JSON.stringify(m.mac.publish));`,
    ],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1: "abcd1234".repeat(5),
      },
    },
  ).trim();
  assert.deepEqual(JSON.parse(output), {
    provider: "generic",
    url: "https://secondfire.app/downloads/desktop/secondfire/",
  });
});
