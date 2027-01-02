import { bestEffort } from "@secondfire/logging/best-effort";
import { desktopBridge } from "../platform/desktop";
import { dictation as composerDictation } from "./dictation.js";
import { publishSignedInUser, watchOtherTabs } from "./signed-in-user.js";

/** Only leaving a session invalidates queued hang-ups. Switching Space keeps the same user. */
export function createCallLifecycle(
  endCall: () => void,
  dropCall: () => void,
  waitForCallClose: () => Promise<void>,
) {
  let identity: string | null | undefined;
  let leaving = false;
  let sessionEpoch = 0;

  /** Set once the session changed under this page; a pending sign-out then reloads instead. */
  let sessionChangedHere = false;
  function sessionChangedUnderPage(): boolean {
    return sessionChangedHere;
  }

  /** The session is already gone: end the call without a hang-up the old user can no longer send. */
  function endCallSignedOut(): void {
    sessionEpoch += 1;
    composerDictation.stop("cancel");
    dropCall();
  }

  /**
   * The session changed under this page: end the call here, then load a fresh page so nothing
   * from the old session, such as a pending call start or a queued request, survives.
   */
  function reloadForNewSession(): void {
    endCallSignedOut();
    // A sign-out still waiting to send must not send it with the new session's cookie.
    sessionChangedHere = true;
    // Already leaving, for example signing out: that page load is fresh too.
    if (leaving) return;
    leaving = true;
    window.location.reload();
  }

  /**
   * Hangs up while the session still exists, waiting at most `CALL_HANG_UP_WAIT_MS` for pending
   * sends and hang-ups. Hang-ups still queued after that are dropped: by the time they run, the
   * cookie they send may belong to no one or to another user. The page is left right after.
   */
  async function endCallBeforeSignOut(): Promise<void> {
    leaving = true;
    // The Mac's menu bar empties as the person leaves, without waiting for the server.
    void bestEffort("clear desktop activity", desktopBridge()?.activity?.depart());
    composerDictation.stop("cancel");
    endCall();
    await waitForCallClose();
    sessionEpoch += 1;
  }

  /** The page is being left for a new session: nothing more may be sent for the old one. */
  function isLeavingSession(): boolean {
    return leaving;
  }

  /** A call belongs to the signed-in user: when that user changes or signs out, the page reloads. */
  function syncCallIdentity(userId: string | null): void {
    const previous = identity;
    if (previous === userId) return;
    identity = userId;
    publishSignedInUser(userId);
    if (typeof previous === "string") reloadForNewSession();
    else if (userId !== null) watchOtherTabs(() => identity, reloadForNewSession);
  }

  /** This page signed out and leaves on its own: other tabs reload, this one does not. */
  function forgetSignedInUser(): void {
    identity = null;
    publishSignedInUser(null);
  }

  return {
    get identity() {
      return identity;
    },
    get epoch() {
      return sessionEpoch;
    },
    sessionChangedUnderPage,
    endCallSignedOut,
    endCallBeforeSignOut,
    isLeavingSession,
    syncCallIdentity,
    forgetSignedInUser,
  };
}
