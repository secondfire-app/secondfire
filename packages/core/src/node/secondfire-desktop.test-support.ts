import { execFileSync } from "node:child_process";
import path from "node:path";
import { DESKTOP_ROOT, DESKTOP_ROOT_SCRIPT } from "./secondfire-desktop-root.js";

/** Keep both runtime names, including process matchers, inside the test's own directory. */
export function desktopFixture(directory: string) {
  const runtime = path.join(directory, path.basename(DESKTOP_ROOT));
  const relocate = (script: string) =>
    script.replaceAll(/\/tmp\/([\w-]+-desktop)\b/g, `${directory}/$1`);
  execFileSync("bash", ["-eu", "-c", relocate(DESKTOP_ROOT_SCRIPT)]);
  return { runtime, relocate };
}
