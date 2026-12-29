import { existsSync } from "node:fs";
import { secondfireManifest } from "@secondfire/web/server/secondfire-brand";

// On secondfire.app the public site answers for /secondfire/*, so it must carry what the app's
// page and manifest name there.
export const appFiles = [
  ...secondfireManifest().icons.map((icon) => icon.src.slice(1)),
  "secondfire/apple-touch-icon.png",
  "secondfire/favicon.ico",
  "secondfire/favicon.png",
];

/** Fails the build when the built site lacks a file the installed app asks it for. */
export function checkAppFiles(site: URL) {
  const missing = appFiles.filter((file) => !existsSync(new URL(file, site)));
  if (missing.length > 0) throw new Error(`The built site lacks ${missing.join(", ")}`);
}
