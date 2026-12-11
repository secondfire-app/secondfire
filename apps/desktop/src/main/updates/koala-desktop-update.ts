import { desktop } from "../desktop-state.js";
import { LAUNCH_CHECK_DELAY_MS } from "./auto-update.js";

export function koalaMacUpdates() {
  return process.env.KOALA_DESKTOP_UPDATES === "1" && process.platform === "darwin";
}

export function startKoalaUpdateChecks() {
  if (!koalaMacUpdates() || desktop.launchUpdateCheckScheduled) return;
  desktop.launchUpdateCheckScheduled = true;
  const check = () => void desktop.desktopUpdater.check(false);
  setTimeout(check, LAUNCH_CHECK_DELAY_MS).unref();
  setInterval(check, 60 * 60 * 1_000).unref();
}
