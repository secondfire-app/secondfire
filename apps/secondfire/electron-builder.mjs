import { execFile, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { DESKTOP_SCHEME, LEGACY_DESKTOP_SCHEME } from "@secondfire/core/desktop-scheme";
import {
  assertDesktopBrand,
  assertMacProfile,
  assertMacUpdateChannel,
  assertNoAuthorAddresses,
  assertNoAuthorAddressIn,
  assertNoRakazoInAbout,
} from "./check-desktop-package.mjs";
import { assertMacExecutables, labelMacHelpers, localizeMacName } from "./mac-display-names.mjs";
import { macSigningOptions, signDmg, signingIdentity } from "./mac-signing.mjs";

const { build } = JSON.parse(
  readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8"),
);
const mark = "../../packages/secondfire-brand/assets/mobile/icon.png";
// Electron uses this for the bundle filename, profile and Safe Storage service.
const productName = "Secondfire";
const scheme = DESKTOP_SCHEME;
const stack = (
  process.env.SECONDFIRE_DESKTOP_STACK_DIR || process.env.KOALA_DESKTOP_STACK_DIR
)?.trim();
const stackFiles = ["docker-compose.images.yml", ".env.images.example"];
if (stack) {
  if (!path.isAbsolute(stack)) {
    throw new Error("SECONDFIRE_DESKTOP_STACK_DIR must be an absolute path.");
  }
  readFileSync(path.join(stack, stackFiles[0]));
  const template = readFileSync(path.join(stack, stackFiles[1]), "utf8");
  for (const variable of ["RAKAZO_IMAGE", "RAKAZO_COMPUTER_IMAGE"]) {
    if (!new RegExp(`^${variable}=[^\\s#]+`, "m").test(template)) {
      throw new Error(`The Secondfire desktop stack template must set ${variable}.`);
    }
  }
}

export const desktopCloudUrl =
  (process.env.SECONDFIRE_DESKTOP_CLOUD_URL || process.env.KOALA_DESKTOP_CLOUD_URL)?.trim() ||
  "https://secondfire.app";

export const desktopComputerImage = process.env.RAKAZO_COMPUTER_IMAGE?.trim() ?? "";
export const defaultDesktopUpdateUrl = "https://secondfire.app/downloads/desktop/secondfire/";
const signing = signingIdentity();
const configuredUpdateUrl =
  process.env.SECONDFIRE_DESKTOP_UPDATE_URL ?? process.env.KOALA_DESKTOP_UPDATE_URL;
const updateUrl =
  configuredUpdateUrl === undefined
    ? signing
      ? defaultDesktopUpdateUrl
      : null
    : desktopUpdateUrl(configuredUpdateUrl);
if (updateUrl && !signing) {
  throw new Error(
    "SECONDFIRE_DESKTOP_UPDATE_URL requires SECONDFIRE_MAC_APPLE_DEVELOPMENT_SHA1 or both SECONDFIRE_MAC_SIGNING_KEYCHAIN and SECONDFIRE_MAC_SIGNING_IDENTITY.",
  );
}
const nativeStack = process.env.RAKAZO_SERVER_BUNDLE && desktopComputerImage;

function desktopUpdateUrl(value) {
  if (!value?.trim()) return null;
  const url = new URL(value.trim());
  const loopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (
    (!loopback && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "SECONDFIRE_DESKTOP_UPDATE_URL must be an HTTPS directory or an HTTP loopback test directory.",
    );
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  assertNoAuthorAddressIn(decodeURIComponent(url.href), "SECONDFIRE_DESKTOP_UPDATE_URL");
  return url.href;
}

export const desktopDefines = {
  "process.env.SECONDFIRE_PILOT": JSON.stringify("1"),
  "process.env.KOALA_PILOT": JSON.stringify("1"),
  "process.env.SECONDFIRE_DESKTOP_UPDATES": JSON.stringify(updateUrl ? "1" : "0"),
  "process.env.KOALA_DESKTOP_UPDATES": JSON.stringify(updateUrl ? "1" : "0"),
  "process.env.RAKAZO_DESKTOP_NO_NATIVE_STACK": JSON.stringify(nativeStack ? "" : "1"),
  "process.env.RAKAZO_DESKTOP_NO_LOCAL_STACK": JSON.stringify(stack || nativeStack ? "" : "1"),
};

const publish = updateUrl ? { provider: "generic", url: updateUrl } : null;

export default {
  ...build,
  appId: "app.secondfire.desktop",
  productName,
  copyright: "Copyright © 2026 Secondfire",
  // compat-shim(after v0.40.0): keep registering the previous scheme alongside secondfire://.
  protocols: [{ name: "Secondfire", schemes: [scheme, LEGACY_DESKTOP_SCHEME] }],
  extraMetadata: {
    ...build.extraMetadata,
    name: scheme,
    productName,
    author: { name: "Secondfire" },
  },
  files: [...build.files, "!dist/**/*.map"],
  extraResources: [
    { from: "../../packages/secondfire-brand/assets/desktop", to: "app-icons" },
    ...(stack
      ? stackFiles.map((file) => ({ from: path.resolve(stack, file), to: `stack/${file}` }))
      : []),
  ],
  publish: null,
  beforePack: async (context) => {
    const { packager } = context;
    if (!signing && context.electronPlatformName === "darwin") {
      const { default: configureTestBuild } = await import(
        new URL(build.beforePack, new URL("../desktop/", import.meta.url)).href
      );
      await configureTestBuild(context);
    }
    const dist = path.join(packager.projectDir, "dist");
    for (const file of ["main.js", "main-shared.js", "mini-chat.js", "page-app.js", "launch.js"]) {
      await assertNoAuthorAddresses(path.join(dist, file));
    }
  },
  afterPack: async (context) => {
    const { default: verifyMacHelpers } = await import(
      new URL(build.afterPack, new URL("../desktop/", import.meta.url)).href
    );
    await verifyMacHelpers(context, Boolean(signing));
    await packageFreefall(context, productName); // SECONDFIRE: freefall-engine
    const { appOutDir, electronPlatformName } = context;
    if (electronPlatformName === "darwin") {
      const bundle = path.join(appOutDir, `${productName}.app`);
      await assertMacProfile(bundle);
      await assertMacUpdateChannel(bundle);
      await labelMacHelpers(appOutDir, productName, "Secondfire");
      await localizeMacName(bundle, "Secondfire");
      await assertMacExecutables(bundle);
    }
    await assertNoAuthorAddresses(appOutDir);
    await assertNoRakazoInAbout(appOutDir);
    await assertDesktopBrand(appOutDir, electronPlatformName); // SECONDFIRE: freefall-engine
  },
  mac: {
    ...build.mac,
    ...macSigningOptions(signing),
    publish,
    icon: "../../packages/secondfire-brand/assets/secondfire-icon.icns",
    notarize: false,
    extendInfo: {
      ...Object.fromEntries(
        Object.entries(build.mac.extendInfo).map(([key, text]) => [
          key,
          text.replaceAll("Rakazo", "Secondfire"),
        ]),
      ),
      CFBundleName: "Secondfire",
      CFBundleDisplayName: productName,
      CFBundleDevelopmentRegion: "en",
      LSHasLocalizedDisplayName: true,
    },
    extraResources: [
      ...build.mac.extraResources.filter(
        ({ to }) =>
          to.startsWith("mini-chat/") ||
          ["speech/rakazo-speech", "point/rakazo-point", "mac-apps/rakazo-mac-apps"].includes(to),
      ),
      { from: "../secondfire/assets/it.lproj", to: "it.lproj" },
    ],
  },
  // Only the ZIP and its blockmap belong in the update manifest.
  dmg: { ...build.dmg, title: "Secondfire", writeUpdateInfo: false },
  artifactBuildCompleted: async ({ file, target }) => {
    if (signing && file && target?.name === "dmg") await signDmg(file, signing);
  },
  win: { ...build.win, icon: "../../packages/secondfire-brand/assets/secondfire-icon.ico" },
  linux: { ...build.linux, executableName: scheme, icon: mark },
};

// SECONDFIRE: freefall-engine
const exec = promisify(execFile);

function buildInterpreter() {
  const candidates =
    process.platform === "win32"
      ? ["python", "python3"]
      : ["python3.13", "python3.12", "python3.11", "python3"];
  const check =
    "import sys, tarfile; sys.exit(not (sys.version_info >= (3, 11) and hasattr(tarfile, 'data_filter')))";
  for (const command of candidates) {
    if (spawnSync(command, ["-I", "-B", "-c", check], { stdio: "ignore" }).status === 0)
      return command;
  }
  throw new Error("Building the Freefall bundle requires a current Python 3.11 or newer.");
}

/** Stage after Electron has copied the app and before the packager signs its native files. */
async function packageFreefall({ appOutDir, electronPlatformName, arch, packager }, productName) {
  const { Arch } = createRequire(path.join(packager.projectDir, "package.json"))(
    "electron-builder",
  );
  const target = `${electronPlatformName}-${Arch[arch]}`;
  const resources =
    electronPlatformName === "darwin"
      ? path.join(appOutDir, `${productName}.app`, "Contents", "Resources")
      : path.join(appOutDir, "resources");
  const stage = path.join(import.meta.dirname, "../desktop/freefall/desktop.py");
  await exec(
    buildInterpreter(),
    ["-I", "-B", stage, path.join(resources, "secondfire-freefall"), target],
    { timeout: 600_000, windowsHide: true },
  );
}
