import { useSyncExternalStore } from "react";

let restricted = false;
const listeners = new Set<() => void>();

export function setWebAliasRestricted(value: boolean): void {
  if (restricted === value) return;
  restricted = value;
  for (const listener of listeners) listener();
}

export function isWebAliasRestricted(): boolean {
  return restricted;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reactive mirror of `Me.webAliasRestricted` for UI surfaces mounted outside `Shell`. */
export function useWebAliasRestricted(): boolean {
  return useSyncExternalStore(subscribe, isWebAliasRestricted, () => false);
}
