import { execFile, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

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
export async function packageFreefall(
  { appOutDir, electronPlatformName, arch, packager },
  productName,
) {
  const { Arch } = createRequire(path.join(packager.projectDir, "package.json"))(
    "electron-builder",
  );
  const target = `${electronPlatformName}-${Arch[arch]}`;
  const resources =
    electronPlatformName === "darwin"
      ? path.join(appOutDir, `${productName}.app`, "Contents", "Resources")
      : path.join(appOutDir, "resources");
  const stage = path.join(import.meta.dirname, "desktop.py");
  await exec(
    buildInterpreter(),
    ["-I", "-B", stage, path.join(resources, "secondfire-freefall"), target],
    { timeout: 600_000, windowsHide: true },
  );
}
