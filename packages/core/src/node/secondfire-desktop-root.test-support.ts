import { execFileSync } from "node:child_process";
import { DESKTOP_ROOT, DESKTOP_ROOT_SCRIPT } from "./secondfire-desktop-root.js";

/** A launcher can run the boot check again inside a quoted child command. Use the same
 * link and private directory as the screen, both inside this fixture's temporary root. */
export function prepareTestDesktop(runtime: string) {
  const script = DESKTOP_ROOT_SCRIPT.replace(DESKTOP_ROOT, '"$1"');
  execFileSync("sh", ["-eu", "-c", script, "desktop", runtime]);
  return runtime;
}
