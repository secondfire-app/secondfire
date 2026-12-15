import { execFileSync } from "node:child_process";
import { appendFile, readdir, rename } from "node:fs/promises";
import path from "node:path";

// Finder localizes the filename only when the unlocalized display name matches it.
export async function localizeMacName(bundle, label) {
  const resources = path.join(bundle, "Contents", "Resources");
  const names = `\n"CFBundleName" = "${label}";\n"CFBundleDisplayName" = "${label}";\n`;
  for (const locale of await readdir(resources, { withFileTypes: true })) {
    if (locale.isDirectory() && locale.name.endsWith(".lproj")) {
      await appendFile(path.join(resources, locale.name, "InfoPlist.strings"), names);
    }
  }
}

// electron-builder derives helper display names from productName, ignoring mac.extendInfo.
// Electron resolves both helper paths from the main bundle's raw CFBundleName.
export async function labelMacHelpers(appOutDir, productName, label) {
  const frameworks = path.join(appOutDir, `${productName}.app`, "Contents", "Frameworks");
  for (const entry of await readdir(frameworks, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(`${productName} Helper`)) continue;
    if (!entry.name.endsWith(".app")) continue;
    const original = entry.name.slice(0, -".app".length);
    const name = label + original.slice(productName.length);
    const contents = path.join(frameworks, entry.name, "Contents");
    const macos = path.join(contents, "MacOS");
    await rename(path.join(macos, original), path.join(macos, name));
    for (const key of ["CFBundleName", "CFBundleDisplayName", "CFBundleExecutable"]) {
      execFileSync("/usr/bin/plutil", [
        "-replace",
        key,
        "-string",
        name,
        path.join(contents, "Info.plist"),
      ]);
    }
    await rename(path.join(frameworks, entry.name), path.join(frameworks, `${name}.app`));
  }
}
