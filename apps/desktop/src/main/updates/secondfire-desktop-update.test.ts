import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { DesktopUpdateController } from "./auto-update.js";
import { watchInstallFailure } from "./secondfire-desktop-update.js";

const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function ready() {
  const dir = mkdtempSync(join(tmpdir(), "secondfire-update-"));
  directories.push(dir);
  const zip = join(dir, "pending.zip");
  let version = "1.1.0";
  const updater = Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    autoRunAppAfterInstall: true,
    allowDowngrade: false,
    allowPrerelease: false,
    disableWebInstaller: true,
    async checkForUpdates() {
      updater.emit("checking-for-update");
      updater.emit("update-available", { version });
    },
    async downloadUpdate() {
      writeFileSync(zip, version);
      updater.emit("update-downloaded", { version, downloadedFile: zip });
    },
    quitAndInstall: vi.fn(),
  });
  const controller = new DesktopUpdateController(
    { packaged: true, version: "1.0.0", installedVersion: () => "1.0.0" },
    async () => updater,
    { now: () => 1000, iso: () => new Date(1000).toISOString() },
  );
  await controller.check(false);
  await controller.download();
  version = "1.2.0";
  return { controller, updater, zip };
}

it("allows an immediate fresh check after eviction and installs the new offer once", async () => {
  const { controller, updater, zip } = await ready();
  expect(controller.discardMissingDownload()).toBe(false);
  rmSync(zip);
  expect(controller.discardMissingDownload()).toBe(true);
  await controller.check(true);
  expect(await controller.download()).toMatchObject({ phase: "ready", availableVersion: "1.2.0" });
  await controller.install();
  expect(updater.quitAndInstall).toHaveBeenCalledOnce();
});

it("quits without staging a removed archive", async () => {
  const { controller, updater, zip } = await ready();
  rmSync(zip);
  expect(controller.installBeforeQuit()).toBeNull();
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
});

it("shows a late staging failure once and keeps local paths out of the alert", async () => {
  const { controller, updater, zip } = await ready();
  const alert = vi.fn();
  await controller.install();
  watchInstallFailure(controller, alert);
  expect(alert).not.toHaveBeenCalled();
  updater.emit("error", new Error(`Cannot pipe ${zip}`));
  expect(alert).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "warning", detail: controller.state().message }),
  );
  expect(controller.state().message).not.toContain(zip);
  await controller.install();
  updater.emit("error", new Error("retry failed"));
  expect(alert).toHaveBeenCalledOnce();
});
