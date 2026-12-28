import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AdapterContext, ComputerAction, ComputerRef } from "@secondfire/adapter-kit";
import { DEFAULT_DESKTOP_ENV, locateDesktopCommand } from "@secondfire/core/node/desktop-runtime";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LinuxDesktop } from "./linux-desktop.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "desktop-refusal-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const context: AdapterContext = {
  operationId: "operation",
  traceId: "trace",
  spaceId: "space",
  userId: "user",
  botId: "bot",
  signal: new AbortController().signal,
};
const computer: ComputerRef = { id: "box", botId: "bot", kind: "boat", providerRef: "box" };

it.each<ComputerAction>([
  { kind: "open", path: "https://example.test" },
  { kind: "launch", application: "browser" },
  { kind: "focus", application: "browser" },
])("reports a refused desktop folder instead of a finished $kind", async (action) => {
  const root = path.join(dir, "secondfire-desktop");
  const opened = path.join(dir, "opened");
  const run = (command: string) => {
    const { status, stdout, stderr } = spawnSync(
      "bash",
      ["-c", `wmctrl() { :; }\n${command.replaceAll("/tmp/secondfire-desktop", root)}\nwait`],
      { encoding: "utf8" },
    );
    return { code: status ?? 1, stdout, stderr };
  };
  const desktop = new LinuxDesktop({
    environment: async () => DEFAULT_DESKTOP_ENV,
    screenUrl: async () => "",
    // The screen was ready a moment ago; only the action itself runs, in a scratch folder.
    run: async (_computer, command) =>
      command.includes("RAKAZO_DESKTOP=")
        ? { code: 0, stdout: "RAKAZO_DESKTOP=0:token" }
        : run(command),
  });
  const act = () => desktop.act(computer, { actions: [action], observe: false }, context);
  const launcher = (folder: string) =>
    writeFileSync(path.join(folder, "browser-launch-1"), `#!/bin/sh\ntouch '${opened}'\n`, {
      mode: 0o755,
    });

  expect(run(locateDesktopCommand()).code).toBe(0);
  launcher(root);
  await act();
  await vi.waitFor(() => expect(existsSync(opened)).toBe(true));

  rmSync(opened);
  rmSync(root);
  mkdirSync(root);
  launcher(root);
  await expect(act()).rejects.toThrow("Recreate the computer");
  expect(existsSync(opened)).toBe(false);
});
