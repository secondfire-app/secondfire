// Builds the web renderer for desktop packages and the native server bundle. It takes only the
// image default from the preset: the native server keeps data levels off unless its own stack
// configuration turns the pilot on, so the renderer must not turn them on by itself. Node runs
// the build so the same command works under cmd.exe, PowerShell and POSIX shells.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const preset = new URL("./deployment.sh", import.meta.url);

/** The build environment: the caller's, plus the preset's default for web images in chats. */
export function rendererBuildEnv(presetText, env) {
  const value = /^export VITE_DEFAULT_REMOTE_IMAGES=(\S+)$/m.exec(presetText)?.[1];
  if (!value) throw new Error("The preset sets no VITE_DEFAULT_REMOTE_IMAGES.");
  return { ...env, VITE_DEFAULT_REMOTE_IMAGES: value };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = spawnSync("pnpm", ["--filter", "@secondfire/web", "build"], {
    cwd: root,
    env: rendererBuildEnv(readFileSync(preset, "utf8"), process.env),
    stdio: "inherit",
    // pnpm is a .cmd shim on Windows, which only a shell can start.
    shell: process.platform === "win32",
  });
  process.exit(result.status ?? 1);
}
