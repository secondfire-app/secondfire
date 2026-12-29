import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  assertDesktopBrand,
  assertMacProfile,
  assertMacUpdateChannel,
  assertNoAuthorAddresses,
  assertNoRakazoInAbout,
} from "../../secondfire/check-desktop-package.mjs";
import { assertMacExecutables } from "../../secondfire/mac-display-names.mjs";
import macHelperName from "./secondfire-mac-helper.cjs";

/**
 * Headless verification for a packaged Secondfire Mac release.
 * Never launches GUI windows, never touches any Keychain, and never invokes ShipIt.
 */
const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "out");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const version = pkg.version;
const dmgPath =
  process.argv.find((arg) => arg.endsWith(".dmg")) ??
  path.join(outDir, `Secondfire-${version}-arm64.dmg`);
const checkLive = process.argv.includes("--check-live");

// 1. Verify bundled ESM entrypoints parse cleanly (catches duplicate banner declarations).
for (const file of ["main.js", "main-shared.js", "mini-chat.js", "page-app.js", "launch.js"]) {
  execFileSync(process.execPath, ["--check", path.join(outDir, "..", "dist", file)], {
    stdio: "inherit",
  });
}

// 2. Verify DMG signature and packaged Secondfire.app contents without launching the app.
execFileSync("/usr/bin/codesign", ["--verify", dmgPath], { stdio: "inherit" });
const mountPoint = mkdtempSync(path.join(tmpdir(), "secondfire-verify-dmg-"));
try {
  execFileSync(
    "/usr/bin/hdiutil",
    ["attach", "-readonly", "-nobrowse", "-mountpoint", mountPoint, dmgPath, "-quiet"],
    { stdio: "inherit" },
  );
  const bundle = path.join(mountPoint, "Secondfire.app");
  if (!existsSync(bundle)) throw new Error("Missing Secondfire.app inside DMG");
  const info = JSON.parse(
    execFileSync(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", path.join(bundle, "Contents", "Info.plist")],
      { encoding: "utf8" },
    ),
  );
  if (info.CFBundleShortVersionString !== version || info.CFBundleVersion !== version) {
    throw new Error(`Expected version ${version}, got ${info.CFBundleShortVersionString}`);
  }
  const updateYml = readFileSync(
    path.join(bundle, "Contents", "Resources", "app-update.yml"),
    "utf8",
  );
  if (!updateYml.includes("url: https://secondfire.app/downloads/desktop/secondfire/")) {
    throw new Error(`Unexpected app-update.yml:\n${updateYml}`);
  }
  await assertMacUpdateChannel(bundle);
  const asarBytes = readFileSync(path.join(bundle, "Contents", "Resources", "app.asar"));
  if (asarBytes.includes(Buffer.from("test.koalamanager.com", "utf8"))) {
    throw new Error("Packaged app.asar still references the legacy domain");
  }
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle], {
    stdio: "inherit",
  });
  await assertMacProfile(bundle);
  await assertMacExecutables(bundle);
  macHelperName.binaries(path.join(bundle, "Contents"), true);
  await assertNoAuthorAddresses(bundle);
  await assertNoRakazoInAbout(bundle);
  await assertDesktopBrand(bundle);
  console.log(`DMG verified headless: Secondfire.app ${version} (no GUI, no Keychain)`);
} finally {
  try {
    execFileSync("/usr/bin/hdiutil", ["detach", mountPoint, "-quiet"], { stdio: "ignore" });
  } catch {
    // Best-effort detach.
  }
  rmSync(mountPoint, { recursive: true, force: true });
}

// 3. Optional read-only HTTP checks against https://secondfire.app (no accounts, no GUI).
if (checkLive) {
  const checks = [
    ["GET", "https://secondfire.app/app", undefined],
    ["GET", "https://secondfire.app/app/sign-in", undefined],
    ["POST", "https://secondfire.app/rpc/health", JSON.stringify({ json: {} })],
    ["GET", "https://secondfire.app/api/auth/get-session", undefined],
    ["GET", "https://secondfire.app/downloads/desktop/secondfire/latest-mac.yml", undefined],
  ];
  for (const [method, url, body] of checks) {
    const res = await fetch(url, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body,
    });
    console.log(`${method} ${url} -> ${res.status}`);
    if (res.status !== 200)
      throw new Error(`Expected 200 from ${method} ${url}, got ${res.status}`);
  }
}
