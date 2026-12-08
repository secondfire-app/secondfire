import { readFileSync } from "node:fs";
import path from "node:path";
import { assertNoAuthorAddresses } from "./check-desktop-package.mjs";

const { build } = JSON.parse(
  readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8"),
);
const mark = "../../packages/koala-brand/assets/mobile/icon.png";
const productName = "Koala Team";
const scheme = "koala-team";
const stack = process.env.KOALA_DESKTOP_STACK_DIR?.trim();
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

export const desktopDefines = {
  "process.env.RAKAZO_DESKTOP_CLOUD_URL": JSON.stringify("https://app.koalamanager.com"),
  "process.env.RAKAZO_DESKTOP_LINK_SCHEME": JSON.stringify(scheme),
  "process.env.RAKAZO_DESKTOP_NO_UPDATES": '"1"',
  "process.env.RAKAZO_DESKTOP_NO_NATIVE_STACK": '"1"',
  "process.env.RAKAZO_DESKTOP_COMPUTER_IMAGE": '""',
  "process.env.RAKAZO_DESKTOP_NO_LOCAL_STACK": JSON.stringify(stack ? "" : "1"),
};

export default {
  ...build,
  appId: "com.koalamanager.team",
  productName,
  protocols: [{ name: productName, schemes: [scheme] }],
  extraMetadata: { ...build.extraMetadata, name: scheme, productName },
  files: [...build.files, "!dist/**/*.map"],
  extraResources: [
    ...build.extraResources.filter(({ to }) => to === "app-icons"),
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
  afterPack: async ({ appOutDir }) => {
    await assertNoAuthorAddresses(appOutDir);
  },
  mac: {
    ...build.mac,
    icon: mark,
    notarize: false,
    extendInfo: {
      NSMicrophoneUsageDescription:
        "Koala Team uses the microphone for dictation and voice calls with your bots.",
      NSSpeechRecognitionUsageDescription:
        "Koala Team turns what you say into text for dictation and voice calls with your bots.",
    },
    extraResources: [
      ...build.mac.extraResources.filter(({ to }) => to === "speech/rakazo-speech"),
      { from: "../koala-pilot/assets/it.lproj", to: "it.lproj" },
    ],
  },
  win: { ...build.win, icon: "../../packages/koala-brand/assets/koala-icon.ico" },
  linux: { ...build.linux, executableName: scheme, icon: mark },
};
