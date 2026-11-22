import { useSyncExternalStore } from "react";

const TOUCH_SCREEN = "(hover: none)";

/**
 * Koala: a screen that is only touched (a phone, a tablet without a mouse), as the stylesheet
 * reads it. A wide screen with a mouse answers false, and so does a place without media
 * queries.
 */
export function koalaTouchScreen(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.(TOUCH_SCREEN).matches === true;
}

function subscribe(onChange: () => void): () => void {
  const query = typeof window === "undefined" ? undefined : window.matchMedia?.(TOUCH_SCREEN);
  query?.addEventListener?.("change", onChange);
  return () => query?.removeEventListener?.("change", onChange);
}

/** `koalaTouchScreen`, followed when a mouse is plugged in or taken away. */
export function useKoalaTouchScreen(): boolean {
  return useSyncExternalStore(subscribe, koalaTouchScreen, () => false);
}
