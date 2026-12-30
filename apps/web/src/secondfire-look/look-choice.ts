import { isSecondfireRenderer } from "@secondfire/secondfire-brand/web";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { SessionGateInput } from "../lib/auth/session-gate";
import { sessionGate } from "../lib/auth/session-gate";
import { desktopBridge } from "../lib/platform/desktop";
import { readStoredString, writeStoredString } from "../lib/preferences/stored-preference";
import { applyUiAppearance } from "../lib/preferences/ui-appearance";
import { setNewLookShown } from "./look-shown";

/**
 * Which look an account uses in this window. The choice is kept per window, so two windows can
 * show the two looks side by side, and per account. A new window starts from the last choice made
 * on this device. The bare key says what the signed-in account chose: `public/theme.js` reads it
 * before the first paint, when nobody knows the account yet.
 */
const LOOK_KEY = "secondfire.look";
const accountKey = (userId: string) => `${LOOK_KEY}.${userId}`;
const saved = (on: boolean) => (on ? "new" : "current");

const choices = new Map<string, boolean>();
const listeners = new Set<() => void>();

export function readWindowString(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeWindowString(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Without window storage the choice lasts until the page reloads.
  }
}

function readChoice(userId: string): boolean {
  let on = choices.get(userId);
  if (on === undefined) {
    const key = accountKey(userId);
    on = (readWindowString(key) ?? readStoredString(key)) === saved(true);
    choices.set(userId, on);
  }
  return on;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The desktop's Point and Ask panel is a small window that shows one chat, so it has no frame. */
export function hasTwoLooks() {
  return isSecondfireRenderer() && !desktopBridge()?.pointAsk;
}

/** Whether the account chose the new look for this window. */
export function useNewLook(userId: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () =>
    userId && hasTwoLooks() ? readChoice(userId) : false,
  );
}

export function setNewLook(userId: string, on: boolean) {
  choices.set(userId, on);
  writeWindowString(accountKey(userId), saved(on));
  writeStoredString(accountKey(userId), saved(on));
  for (const listener of listeners) listener();
}

/** The look belongs to the app's own pages: sign-in, invitations, admin and shared pages keep theirs. */
function isAppPage(pathname: string) {
  return pathname === "/app" || pathname.startsWith("/app/");
}

/**
 * Whether the page at this address is drawn in the new look, for the one component that renders
 * the routes. Until the session is known the window keeps what it painted at load.
 */
export function useNewLookOnPage(
  session: SessionGateInput & { data: { user?: { id: string } } | null | undefined },
  pathname: string,
): boolean {
  const userId = session.data?.user?.id;
  const gate = sessionGate(session);
  const sessionKnown = gate === "authenticated" || gate === "anonymous";
  const chosen = useNewLook(userId);
  const on = chosen && isAppPage(pathname);
  // The pages below ask newLookShown() while they render, which is before any effect runs.
  if (sessionKnown) setNewLookShown(on);
  useLayoutEffect(() => {
    if (!sessionKnown) return;
    const root = document.documentElement;
    if ((root.dataset.look === saved(true)) === on) return;
    if (on) root.dataset.look = saved(true);
    else delete root.dataset.look;
    applyUiAppearance();
  }, [sessionKnown, on]);
  useLayoutEffect(() => {
    if (!sessionKnown || !hasTwoLooks()) return;
    writeWindowString(LOOK_KEY, saved(chosen));
    writeStoredString(LOOK_KEY, userId ? readStoredString(accountKey(userId)) : null);
    if (userId) writeWindowString(accountKey(userId), saved(chosen));
  }, [sessionKnown, userId, chosen]);
  return on;
}
