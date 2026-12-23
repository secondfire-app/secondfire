import { copyFile, mkdir, rm } from "node:fs/promises"; // SECONDFIRE: distribution
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brandDesktopWindows } from "./secondfire-build.mjs"; // SECONDFIRE: brand

// tsc only emits the TypeScript sources; the preload bridges and the setup
// window's static assets have to be copied into dist alongside them.
const STATIC_FILES = [
  "preload/preload.cjs",
  "preload/point-permission.cjs",
  "point-overlay-renderer/point-permission.html",
  "point-overlay-renderer/point-permission.css",
  "preload/setup-preload.cjs",
  "preload/page-app-preload.cjs",
  "preload/point-overlay-preload.cjs",
  "point-overlay-renderer/point-overlay.html",
  "point-overlay-renderer/point-overlay.css",
  "point-overlay-renderer/point-overlay.js",
  "page-app-renderer/page-app-shell.html",
  "page-app-renderer/page-app-shell.css",
  "page-app-renderer/page-app-shell.js",
  "setup-renderer/setup.html",
  "setup-renderer/setup.css",
  "setup-renderer/setup.js",
  "offline-renderer/offline.html",
  "offline-renderer/offline.css",
  "offline-renderer/offline.js",
];
const TOKENS_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../packages/ui-tokens/src/tokens.css",
);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

await mkdir(dist, { recursive: true });
// SECONDFIRE: distribution
const staticFiles =
  (process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1"
    ? STATIC_FILES.filter((file) => file !== "setup-renderer/setup.html")
    : STATIC_FILES;
await Promise.all([
  // SECONDFIRE: distribution
  ...staticFiles.map((file) =>
    copyFile(path.join(root, "src", file), path.join(dist, path.basename(file))),
  ),
  copyFile(TOKENS_FILE, path.join(dist, "tokens.css")),
]);
// SECONDFIRE: distribution
if ((process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1") {
  await rm(path.join(dist, "setup.html"), { force: true });
  await brandDesktopWindows(dist); // SECONDFIRE: brand
}
