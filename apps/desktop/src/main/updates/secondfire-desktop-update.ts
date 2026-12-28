import type { DesktopUpdateState } from "@secondfire/contracts";
import type { BrowserWindow } from "electron";
import { dialog, Notification } from "electron";
import { desktop } from "../desktop-state.js";
import { t } from "../i18n.js";
import { desktopDisplayName } from "../secondfire-desktop.js"; // SECONDFIRE: brand
import type { DesktopUpdateController } from "./auto-update.js";
import { LAUNCH_CHECK_DELAY_MS } from "./auto-update.js";

export function enabled() {
  return (
    (process.env.SECONDFIRE_DESKTOP_UPDATES || process.env.KOALA_DESKTOP_UPDATES) === "1" &&
    process.platform === "darwin"
  );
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
  const { phase } = updater.state();
  if (!manual || phase === "ready" || phase === "installing") return updater.state();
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

// Squirrel first reads the ZIP at restart. Avoid a second prompt when replacing an evicted ZIP.
let recovering = false;

export function shouldOfferRestart() {
  return enabled() && !recovering;
}

export function recoverDownload(alertParent: () => BrowserWindow | null) {
  const updater = desktop.desktopUpdater;
  if (!enabled() || updater.installedElsewhere() || !updater.discardMissingDownload()) {
    return undefined;
  }
  recovering = true;
  return check(true, alertParent).finally(() => {
    recovering = false;
  });
}

// quitAndInstall returns before Squirrel finishes reading and validating the ZIP.
export function watchInstallFailure(
  updater: DesktopUpdateController,
  alert: (options: Electron.MessageBoxOptions) => unknown,
) {
  // The refreshed feed may no longer offer an update.
  if (updater.state().phase === "idle") {
    void alert({ message: upToDateMessage() });
    return;
  }
  const unsubscribe = updater.subscribe(report);
  report(updater.state());

  function report(state: DesktopUpdateState) {
    if ((state.phase === "ready" || state.phase === "installing") && !state.message) return;
    unsubscribe();
    if (state.message) {
      void alert({
        type: "warning",
        message: t("Could not install the update."),
        detail: state.message,
      });
    }
  }
}

export function readyMessage(state: DesktopUpdateState) {
  return enabled()
    ? t("{name} {version} is ready to install.", {
        name: desktopDisplayName(),
        version: state.availableVersion ?? "",
      })
    : undefined;
}

function upToDateMessage() {
  return t("{name} is up to date.", { name: desktopDisplayName() });
}

export function currentMessage() {
  return enabled() ? upToDateMessage() : undefined;
}
