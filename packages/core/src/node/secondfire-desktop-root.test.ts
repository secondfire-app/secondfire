import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  DESKTOP_ROOT,
  eitherDesktopRoot,
  locateDesktopCommand,
} from "./secondfire-desktop-root.js";

let dir: string;
let current: string;
let former: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "desktop-root-"));
  current = path.join(dir, "secondfire-desktop");
  former = path.join(dir, "koala-desktop");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const bootScript = readFileSync(
  path.resolve(
    import.meta.dirname,
    "../../../../infra/sandboxes/computer/secondfire-desktop/desktop-root.sh",
  ),
  "utf8",
);

it.each([
  ["the server", locateDesktopCommand()],
  ["the image at boot", bootScript],
])("%s keeps one folder under both names", (_name, command) => {
  const run = () =>
    execFileSync("bash", ["-euc", command.replaceAll(DESKTOP_ROOT, current)], { cwd: dir });

  // A computer from before the rename: its live slots and tokens show under the new name.
  mkdirSync(former);
  writeFileSync(path.join(former, "control-token-1"), "fixture");
  run();
  run();
  expect(readFileSync(path.join(current, "control-token-1"), "utf8")).toBe("fixture");
  writeFileSync(path.join(current, "browser-profile-2"), "profile");
  expect(readFileSync(path.join(former, "browser-profile-2"), "utf8")).toBe("profile");

  // A new computer: the previous server finds the same folder under its own name.
  rmSync(current);
  rmSync(former, { recursive: true });
  run();
  run();
  writeFileSync(path.join(former, "control-token-1"), "fixture");
  expect(readFileSync(path.join(current, "control-token-1"), "utf8")).toBe("fixture");
  expect(existsSync(path.join(current, "secondfire-desktop"))).toBe(false);
});

it("finds processes started under either name and no other", () => {
  const pattern = new RegExp(eitherDesktopRoot(`-unixsock ${DESKTOP_ROOT}/sockets/control-1-`));
  expect(pattern.test("x11vnc -unixsock /tmp/secondfire-desktop/sockets/control-1-a")).toBe(true);
  expect(pattern.test("x11vnc -unixsock /tmp/koala-desktop/sockets/control-1-a")).toBe(true);
  expect(pattern.test("x11vnc -unixsock /tmp/other-desktop/sockets/control-1-a")).toBe(false);
});
