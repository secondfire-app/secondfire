import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";

// electron-builder derives helper display names from productName, ignoring mac.extendInfo.
// Update just their display labels after packaging and before code signing.
export async function labelMacHelpers(appOutDir, productName, label) {
  const frameworks = path.join(appOutDir, `${productName}.app`, "Contents", "Frameworks");
  for (const entry of await readdir(frameworks, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(`${productName} Helper`)) continue;
    if (!entry.name.endsWith(".app")) continue;
    const suffix = entry.name.slice(productName.length, -".app".length);
    const file = path.join(frameworks, entry.name, "Contents", "Info.plist");
    execFileSync("/usr/bin/plutil", [
      "-replace",
      "CFBundleDisplayName",
      "-string",
      label + suffix,
      file,
    ]);
  }
}
