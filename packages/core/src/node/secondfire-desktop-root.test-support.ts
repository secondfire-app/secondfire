import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DESKTOP_ROOT, DESKTOP_ROOT_SCRIPT } from "./secondfire-desktop-root.js";

/** A launcher can run the boot check again inside a quoted child command. Use the same
 * link and private directory as the screen, both inside this fixture's temporary root. */
export function prepareTestDesktop(runtime: string) {
  const script = DESKTOP_ROOT_SCRIPT.replace(DESKTOP_ROOT, '"$1"');
  execFileSync("sh", ["-eu", "-c", script, "desktop", runtime]);
  return runtime;
}

/** A private socket path keeps parallel terminal leases and their cleanup disjoint. */
export function terminalFixture(display: number) {
  const parent = mkdtempSync(path.join(tmpdir(), "sf-term-"));
  const runtime = prepareTestDesktop(path.join(parent, "desk"));
  return {
    target: `${runtime}/desktop-targets/terminal-${display}`,
    control: `${runtime}/control-token-${display}`,
    staging: `${runtime}/terminal-target-next-${display}`,
    local: (command: string) => command.replaceAll(DESKTOP_ROOT, runtime),
    close: () => {
      spawnSync("pkill", ["-KILL", "-f", `${runtime}/sockets/terminal-${display}-`]);
      rmSync(parent, { recursive: true, force: true });
    },
  };
}
