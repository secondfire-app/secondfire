import type { DesktopUpdateState } from "@rakazo/contracts";
import type { BrowserWindow } from "electron";
import { app, dialog, Notification } from "electron";
import { desktop } from "../desktop-state.js";
import { t } from "../i18n.js";
import { LAUNCH_CHECK_DELAY_MS } from "./auto-update.js";

export function enabled() {
  return process.env.KOALA_DESKTOP_UPDATES === "1" && process.platform === "darwin";
}

export function startChecks() {
  if (!enabled() || desktop.launchUpdateCheckScheduled) return;
  desktop.launchUpdateCheckScheduled = true;
  const check = () => void desktop.desktopUpdater.check(false);
  setTimeout(check, LAUNCH_CHECK_DELAY_MS).unref();
  setInterval(check, 60 * 60 * 1_000).unref();
}

export function menuCheck(manual: boolean, alertParent: () => BrowserWindow | null) {
  if (!enabled()) return undefined;
  return check(manual, alertParent);
}

async function check(manual: boolean, alertParent: () => BrowserWindow | null) {
  const updater = desktop.desktopUpdater;
  if (!manual || updater.state().phase === "ready") return updater.state();
  const parent = alertParent();
  const message = t("Checking for and downloading updates…");
  const dismiss = new AbortController();
  const sheet = parent
    ? dialog.showMessageBox(parent, {
        message,
        buttons: [t("OK")],
        signal: dismiss.signal,
      })
    : undefined;
  const notification =
    !parent && Notification.isSupported()
      ? new Notification({ title: message, silent: true })
      : null;
  notification?.show();
  try {
    const state = await updater.check(true);
    return state.phase === "available" || state.phase === "downloading"
      ? await updater.download()
      : state;
  } finally {
    dismiss.abort();
    notification?.close();
    await sheet;
  }
}

export function readyMessage(state: DesktopUpdateState) {
  return enabled()
    ? t("{name} {version} is ready to install.", {
        name: app.name,
        version: state.availableVersion ?? "",
      })
    : undefined;
}

export function currentMessage() {
  return enabled() ? t("{name} is up to date.", { name: app.name }) : undefined;
}
