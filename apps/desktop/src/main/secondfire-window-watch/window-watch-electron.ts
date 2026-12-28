import type { HostScreen } from "@secondfire/adapters/host-screen";
import { setWindowWatchHost } from "@secondfire/adapters/user-device-client";
import { dialog, powerMonitor } from "electron";
import { desktop } from "../desktop-state.js";
import { liveWindowTarget, secondfireLiveShare } from "../point-ask/point-controller.js";
import { windowWatchQuestions } from "./window-watch-dialogs.js";
import { createDesktopWindowWatch } from "./window-watch-host.js";

/** Lets the person's phone watch the window shared with Point and Ask live on this Mac. */
export function startWindowWatch(screen: () => HostScreen | undefined) {
  const locked = () => powerMonitor.getSystemIdleState(1) === "locked";
  // On macOS only a message box with a parent window can be dismissed, and one without a
  // parent blocks this process, so with no open window the answer is no.
  const questions = windowWatchQuestions(async (options) => {
    const parent = desktop.mainWindow;
    if (!parent || parent.isDestroyed()) return options.cancelId ?? 0;
    parent.show();
    return (await dialog.showMessageBox(parent, options)).response;
  });
  setWindowWatchHost(
    createDesktopWindowWatch({
      share: secondfireLiveShare,
      target: liveWindowTarget,
      screen,
      locked,
      lockSignal(until) {
        const lock = new AbortController();
        if (locked()) lock.abort();
        const onLock = () => lock.abort();
        powerMonitor.on("lock-screen", onLock);
        const release = () => powerMonitor.off("lock-screen", onLock);
        lock.signal.addEventListener("abort", release, { once: true });
        until.addEventListener("abort", release, { once: true });
        return lock.signal;
      },
      ...questions,
    }),
  );
}
