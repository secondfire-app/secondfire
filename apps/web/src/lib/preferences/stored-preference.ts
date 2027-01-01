import { createListeners } from "@secondfire/core";
import { useSyncExternalStore } from "react";

/** Local storage, or null where it is missing or the browser blocks it (reading it throws). */
export function readableLocalStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Reads a saved string. Missing, blocked, or unavailable storage reads as nothing saved. */
export function readStoredString(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Saves a string, or removes the key for `null`. Storage failures are ignored. */
export function writeStoredString(key: string, value: string | null): boolean {
  try {
    if (typeof localStorage === "undefined") return false; // SECONDFIRE: local-voice
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    // Private mode / quota: the in-memory value still applies.
    return false; // SECONDFIRE: local-voice
  }
}

export type StoredPreference<T> = {
  get(): T;
  getVerified(): T; // SECONDFIRE: local-voice
  set(value: T): T;
  subscribe(listener: () => void): () => void;
  use(): T;
};

/**
 * A device-local preference: read once from storage, kept in memory, and shared with every
 * subscriber. A change saved in another tab replaces the value here too. `parse` receives `null`
 * when nothing is saved or storage is unreadable, so it also decides the default; `serialize`
 * returning `null` removes the key.
 */
export function createStoredPreference<T>({
  key,
  parse,
  serialize,
}: {
  key: string;
  parse: (raw: string | null) => T;
  serialize: (value: T) => string | null;
}): StoredPreference<T> {
  const listeners = createListeners();
  let loaded = false;
  let unsaved = false; // SECONDFIRE: local-voice
  let current: T;

  function get(): T {
    if (!loaded) {
      current = parse(readStoredString(key));
      loaded = true;
    }
    return current;
  }

  function set(value: T): T {
    current = value;
    loaded = true;
    unsaved = !writeStoredString(key, serialize(value)); // SECONDFIRE: local-voice
    listeners.emit();
    return value;
  }

  // Preferences are module singletons, so this listener lives as long as the page.
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
      // A null key means another tab cleared all of local storage. Session storage is not ours.
      if (event.key !== key && event.key !== null) return;
      if (event.storageArea !== readableLocalStorage()) return;
      // Read the saved value now: a queued event can be older than a write made since.
      current = parse(readStoredString(key));
      loaded = true;
      unsaved = false; // SECONDFIRE: local-voice
      listeners.emit();
    });
  }

  return {
    get,
    getVerified() {
      // SECONDFIRE: local-voice
      if (typeof window === "undefined") return get();
      const stored = parse(localStorage.getItem(key));
      return unsaved ? current : stored;
    },
    set,
    subscribe: listeners.subscribe,
    use: () => useSyncExternalStore(listeners.subscribe, get, get),
  };
}
