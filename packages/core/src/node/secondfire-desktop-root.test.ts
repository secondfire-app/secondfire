import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DESKTOP_ENV,
  ensureScreenCommand,
  interactiveScreenCommand,
  managedDesktopCommand,
  screenDisplayArgv,
  terminalCommand,
} from "./desktop-runtime.js";
import {
  DESKTOP_ROOT,
  DESKTOP_ROOT_SCRIPT,
  eitherDesktopRoot,
  locateDesktopCommand,
} from "./secondfire-desktop-root.js";

const FORMER = "koala-desktop";
let dir: string;
let current: string;
let former: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "desktop-root-"));
  current = path.join(dir, "secondfire-desktop");
  former = path.join(dir, FORMER);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const bootScript = readFileSync(
  path.resolve(
    import.meta.dirname,
    "../../../../infra/sandboxes/computer/secondfire-desktop/desktop-root.sh",
  ),
  "utf8",
);

const steps = (script: string) =>
  script
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n")
    .trim();

it("runs the same steps in the image and from the server", () => {
  expect(steps(bootScript)).toBe(DESKTOP_ROOT_SCRIPT);
});

describe.each([
  ["the server", locateDesktopCommand()],
  ["the image at boot", bootScript],
])("%s", (_name, command) => {
  const script = () => command.replaceAll(DESKTOP_ROOT, current);
  const run = (shims = "") =>
    spawnSync("bash", ["-euc", script()], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, PATH: `${shims}:${process.env.PATH}` },
    });
  /** Commands that do something first, then what they normally do. */
  const shims = (names: string[], first: string) => {
    const bin = path.join(dir, "bin");
    mkdirSync(bin);
    for (const name of names) {
      const real = execFileSync("bash", ["-c", `command -v ${name}`], { encoding: "utf8" }).trim();
      writeFileSync(path.join(bin, name), `#!/bin/bash\n${first}\nexec ${real} "$@"\n`, {
        mode: 0o755,
      });
    }
    return bin;
  };
  const expectOneFolder = () => {
    expect(statSync(current).ino).toBe(statSync(former).ino);
    expect(readdirSync(former)).not.toContain(FORMER);
    expect(readdirSync(former)).not.toContain("secondfire-desktop");
  };

  it("keeps the files of a computer from before the rename", () => {
    mkdirSync(former);
    writeFileSync(path.join(former, "control-token-1"), "fixture");
    expect(run().status).toBe(0);
    expect(run().status).toBe(0);
    expect(readFileSync(path.join(current, "control-token-1"), "utf8")).toBe("fixture");
    expectOneFolder();
  });

  it("gives one folder when the previous release creates its own at any step", () => {
    const bin = shims(["mkdir", "ln", "python3"], `/bin/mkdir -p '${former}'`);
    expect(run(bin).status).toBe(0);
    expectOneFolder();
  });

  it("gives one folder to many starts at once", () => {
    const together = `for i in 1 2 3 4 5 6; do ( ${script()}\n) & mkdir -p '${former}' & done
      for job in $(jobs -p); do wait "$job"; done`;
    execFileSync("bash", ["-euc", together], { cwd: dir });
    expectOneFolder();
  });

  it("closes the folder to other users, also one found open", () => {
    expect(run().status).toBe(0);
    expect(statSync(former).mode & 0o777).toBe(0o700);
    chmodSync(former, 0o755);
    expect(run().status).toBe(0);
    expect(statSync(current).mode & 0o777).toBe(0o700);
  });

  it("refuses two real folders and leaves both as found", () => {
    for (const folder of [current, former]) {
      mkdirSync(folder, { mode: 0o755 });
      writeFileSync(path.join(folder, "control-token-1"), path.basename(folder));
    }
    const { status, stderr } = run();
    expect(status).toBe(1);
    expect(stderr).toContain("Recreate the computer");
    for (const folder of [current, former]) {
      expect(statSync(folder).mode & 0o777).toBe(0o755);
      expect(readdirSync(folder)).toEqual(["control-token-1"]);
      expect(readFileSync(path.join(folder, "control-token-1"), "utf8")).toBe(
        path.basename(folder),
      );
    }
  });

  it.each(["secondfire-desktop", FORMER])("refuses %s linked elsewhere", (name) => {
    const elsewhere = path.join(dir, "elsewhere");
    mkdirSync(elsewhere, { mode: 0o755 });
    symlinkSync(elsewhere, path.join(dir, name));
    expect(run().status).toBe(1);
    expect(readlinkSync(path.join(dir, name))).toBe(elsewhere);
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(statSync(elsewhere).mode & 0o777).toBe(0o755);
  });

  it("refuses a folder of another user", () => {
    mkdirSync(former, { mode: 0o755 });
    // The folder is ours, so the run takes another identity instead.
    const bin = shims(["id"], "echo 4242; exit 0");
    expect(run(bin).status).toBe(1);
    expect(statSync(former).mode & 0o777).toBe(0o755);
    expect(existsSync(current)).toBe(false);
  });
});

it("finds processes started under either name and no other", () => {
  const pattern = new RegExp(eitherDesktopRoot(`-unixsock ${DESKTOP_ROOT}/sockets/control-1-`));
  expect(pattern.test("x11vnc -unixsock /tmp/secondfire-desktop/sockets/control-1-a")).toBe(true);
  expect(pattern.test(`x11vnc -unixsock /tmp/${FORMER}/sockets/control-1-a`)).toBe(true);
  expect(pattern.test("x11vnc -unixsock /tmp/other-desktop/sockets/control-1-a")).toBe(false);
});

it.each([
  ["view", ensureScreenCommand(0, "bot", "secret"), 1],
  ["control", interactiveScreenCommand(true, "secret"), 2],
  ["terminal", terminalCommand("control", "secret", "/work"), 2],
  ["assignment", managedDesktopCommand("bot", "run:1", DEFAULT_DESKTOP_ENV, "secret"), 2],
])("writes each %s key file for its owner only", (_name, command, writes) => {
  // Only the lines that write a key: the rest of these commands starts a desktop.
  const lines = command
    .split("\n")
    .filter((line) => /printf .*>\S*(-token-|-target-next-|slot\.next)/.test(line));
  expect(lines).toHaveLength(writes);
  mkdirSync(current);
  for (const line of lines) {
    const script = `umask 022; desired=secret view_token=secret slot=${current}/bot.slot\n${line}`;
    execFileSync("bash", ["-ec", script.replaceAll(DESKTOP_ROOT, current)]);
    const [name] = readdirSync(current);
    const file = path.join(current, name!);
    expect(readFileSync(file, "utf8")).toContain("secret");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    rmSync(file);
  }
});

describe("a bot's own command", () => {
  const slot = () => path.join(current, "desktop-assignments", slotName);
  const slotName = `${createHash("sha256").update("bot").digest("hex").slice(0, 32)}.slot`;
  const run = () => {
    const [shell, ...args] = screenDisplayArgv(["sh", "-c", 'echo "$DISPLAY"'], "bot", 3).map(
      (word) => word.replaceAll(DESKTOP_ROOT, current).replaceAll(`/tmp/${FORMER}`, former),
    );
    return spawnSync(shell!, args, {
      encoding: "utf8",
      env: { PATH: process.env.PATH, DISPLAY: ":1" },
    });
  };
  const assign = () => {
    mkdirSync(path.dirname(slot()), { recursive: true });
    writeFileSync(slot(), "1\n");
  };

  it("keeps the display it inherited without a desktop or an assignment", () => {
    expect(run()).toMatchObject({ status: 0, stdout: ":1\n", stderr: "" });
    expect(readdirSync(dir)).toEqual([]);
    mkdirSync(former);
    expect(run()).toMatchObject({ status: 0, stdout: ":1\n", stderr: "" });
  });

  it("does not run on any display when the folder is refused", () => {
    mkdirSync(former);
    symlinkSync(former, current);
    assign();
    expect(run()).toMatchObject({ status: 0, stdout: ":4\n" });

    rmSync(current);
    assign();
    const refused = run();
    expect(refused).toMatchObject({ status: 1, stdout: "" });
    expect(refused.stderr).toContain("Recreate the computer");
  });
});
