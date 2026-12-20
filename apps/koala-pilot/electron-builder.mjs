import { readFileSync } from "node:fs";
import path from "node:path";
import { KOALA_DESKTOP_SCHEME } from "@rakazo/core/koala-desktop-scheme";
import { packageFreefall } from "../desktop/freefall/package.mjs"; // SECONDFIRE: freefall-engine
import {
  assertMacProfile,
  assertNoAuthorAddresses,
  assertNoAuthorAddressIn,
  assertNoRakazoInAbout,
  assertNoVisibleRakazo,
} from "./check-desktop-package.mjs";
import { assertMacExecutables, labelMacHelpers, localizeMacName } from "./mac-display-names.mjs";
import { macSigningOptions, signDmg, signingIdentity } from "./mac-signing.mjs";

const { build } = JSON.parse(
  readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8"),
);
const mark = "../../packages/koala-brand/assets/mobile/icon.png";
// Electron uses this for the bundle filename, profile and Safe Storage service.
const productName = "Secondfire";
const scheme = KOALA_DESKTOP_SCHEME;
const stack = (
  process.env.SECONDFIRE_DESKTOP_STACK_DIR || process.env.KOALA_DESKTOP_STACK_DIR
)?.trim();
const stackFiles = ["docker-compose.images.yml", ".env.images.example"];
if (stack) {
  if (!path.isAbsolute(stack)) throw new Error("KOALA_DESKTOP_STACK_DIR must be an absolute path.");
  readFileSync(path.join(stack, stackFiles[0]));
  const template = readFileSync(path.join(stack, stackFiles[1]), "utf8");
  for (const variable of ["RAKAZO_IMAGE", "RAKAZO_COMPUTER_IMAGE"]) {
    if (!new RegExp(`^${variable}=[^\\s#]+`, "m").test(template)) {
      throw new Error(`The Koala desktop stack template must set ${variable}.`);
    }
  }
}

export const desktopCloudUrl =
  (process.env.SECONDFIRE_DESKTOP_CLOUD_URL || process.env.KOALA_DESKTOP_CLOUD_URL)?.trim() ||
  "https://secondfire.app";

export const desktopComputerImage = process.env.RAKAZO_COMPUTER_IMAGE?.trim() ?? "";
const updateUrl = desktopUpdateUrl(
  process.env.SECONDFIRE_DESKTOP_UPDATE_URL || process.env.KOALA_DESKTOP_UPDATE_URL,
);
const signing = signingIdentity();
if (updateUrl && !signing) {
  throw new Error(
    "KOALA_DESKTOP_UPDATE_URL requires KOALA_MAC_APPLE_DEVELOPMENT_SHA1 or both KOALA_MAC_SIGNING_KEYCHAIN and KOALA_MAC_SIGNING_IDENTITY.",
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
      "KOALA_DESKTOP_UPDATE_URL must be an HTTPS directory or an HTTP loopback test directory.",
    );
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  assertNoAuthorAddressIn(decodeURIComponent(url.href), "KOALA_DESKTOP_UPDATE_URL");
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
  appId: "com.koalamanager.team",
  productName,
  copyright: "Copyright © 2026 Secondfire",
  protocols: [{ name: "Secondfire", schemes: [scheme] }],
  extraMetadata: {
    ...build.extraMetadata,
    name: scheme,
    productName,
    author: { name: "Secondfire" },
  },
  files: [...build.files, "!dist/**/*.map"],
  extraResources: [
    { from: "../../packages/koala-brand/assets/desktop", to: "app-icons" },
    ...(stack
      ? stackFiles.map((file) => ({ from: path.resolve(stack, file), to: `stack/${file}` }))
      : []),
  ],
  publish: null,
  beforePack: async ({ packager }) => {
    const dist = path.join(packager.projectDir, "dist");
    for (const file of ["main.js", "page-app.js", "launch.js"]) {
      await assertNoAuthorAddresses(path.join(dist, file));
    }
  },
  afterPack: async (context) => {
    const { default: verifyMacHelpers } = await import(
      new URL(build.afterPack, new URL("../desktop/", import.meta.url)).href
    );
    await verifyMacHelpers(context);
    await packageFreefall(context, productName); // SECONDFIRE: freefall-engine
    const { appOutDir, electronPlatformName } = context;
    if (electronPlatformName === "darwin") {
      const bundle = path.join(appOutDir, `${productName}.app`);
      await assertMacProfile(bundle);
      await labelMacHelpers(appOutDir, productName, "Secondfire");
      await localizeMacName(bundle, "Secondfire");
      await assertMacExecutables(bundle);
    }
    await assertNoAuthorAddresses(appOutDir);
    await assertNoRakazoInAbout(appOutDir);
    await assertNoVisibleRakazo(appOutDir, electronPlatformName); // SECONDFIRE: freefall-engine
  },
  mac: {
    ...build.mac,
    ...macSigningOptions(signing),
    publish,
    icon: "../../packages/koala-brand/assets/koala-icon.icns",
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
      ...build.mac.extraResources.filter(({ to }) =>
        ["speech/rakazo-speech", "point/rakazo-point", "mac-apps/rakazo-mac-apps"].includes(to),
      ),
      { from: "../koala-pilot/assets/it.lproj", to: "it.lproj" },
    ],
  },
  // Only the ZIP and its blockmap belong in the update manifest.
  dmg: { ...build.dmg, title: "Secondfire", writeUpdateInfo: false },
  artifactBuildCompleted: async ({ file, target }) => {
    if (signing && file && target?.name === "dmg") await signDmg(file, signing);
  },
  win: { ...build.win, icon: "../../packages/koala-brand/assets/koala-icon.ico" },
  linux: { ...build.linux, executableName: scheme, icon: mark },
};
