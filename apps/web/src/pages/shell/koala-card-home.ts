/**
 * Koala: how the agent's card is asked to show its home. The card's own keys (the panel key,
 * the capsule's «Agent panel» row) make the request; the panel (bot-panel.tsx) answers it once.
 * Other ways into the panel (a computer to take over, a model to change) keep opening the view
 * they name, as in the original.
 */

import { useEffect, useSyncExternalStore } from "react";

let homeRequests = 0;
let homeConsumed = 0;
const homeListeners = new Set<() => void>();
const subscribeHome = (listener: () => void) => {
  homeListeners.add(listener);
  return () => {
    homeListeners.delete(listener);
  };
};

/** Asks the card to show its home: now if it is open, or as soon as it opens. */
export function koalaOpenCardHome() {
  homeRequests += 1;
  for (const listener of homeListeners) listener();
}

/** The panel calls this: it goes to the card's home once for each request made above. */
export function useKoalaCardHome(view: string, onViewChange?: (view: "settings") => void) {
  const requests = useSyncExternalStore(
    subscribeHome,
    () => homeRequests,
    () => 0,
  );
  useEffect(() => {
    if (requests === homeConsumed) return;
    homeConsumed = requests;
    if (view !== "settings") onViewChange?.("settings");
  }, [requests, view, onViewChange]);
}
