import { execFileSync } from "node:child_process";
import { appendFile, lstat, readdir, rename } from "node:fs/promises";
import path from "node:path";

function bundleInfo(contents) {
  const file = path.join(contents, "Info.plist");
  return JSON.parse(
    execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], {
      encoding: "utf8",
    }),
  );
}

async function checkExecutable(contents, info, expected) {
  if (info.CFBundleExecutable !== expected) {
    throw new Error(`Expected CFBundleExecutable to be ${expected} in ${contents}`);
  }
  const file = path.join(contents, "MacOS", expected);
  const stat = await lstat(file);
  if (!stat.isFile() || !(stat.mode & 0o111)) throw new Error(`Expected an executable at ${file}`);
}

export async function assertMacExecutables(bundle) {
  const contents = path.join(bundle, "Contents");
  const info = bundleInfo(contents);
  // ShipIt uses the new executable name to rename Koala Team.app into Secondfire.app on update.
  await checkExecutable(contents, info, "Secondfire");
  if (info.CFBundleName !== "Secondfire")
    throw new Error("Expected Secondfire as the Mac bundle name");
  for (const suffix of ["", " (GPU)", " (Plugin)", " (Renderer)"]) {
    const name = `${info.CFBundleName} Helper${suffix}`;
    const helper = path.join(contents, "Frameworks", `${name}.app`, "Contents");
    await checkExecutable(helper, bundleInfo(helper), name);
  }
}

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
  if (productName === label) return;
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
