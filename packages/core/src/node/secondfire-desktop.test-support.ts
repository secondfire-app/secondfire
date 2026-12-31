import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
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

export function terminalDesktop(display: number, cleanup: Array<() => void>) {
  // Keep the path short enough for the server's Unix socket.
  const dir = mkdtempSync("/tmp/term-");
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const desktop = desktopFixture(dir);
  cleanup.unshift(() => {
    spawnSync("pkill", ["-KILL", "-f", `${desktop.runtime}/sockets/terminal-${display}-`]);
  });
  return {
    ...desktop,
    target: path.join(desktop.runtime, "desktop-targets", `terminal-${display}`),
  };
}
