/**
 * Koala: the door between the model choice and the key that opens it. The choice lives beside
 * the field where one writes (it knows the chat and draws the line above the field); since the
 * second look (17/11/2026) it is opened from the «…» key at the top of the chat, in another
 * part of the page. The choice says here what it holds and how to open it; the key reads it.
 */

import { useSyncExternalStore } from "react";

export type KoalaModelDoor = {
  /** The model in use, as the choice names it. */
  model: string;
  /** The effort in use, already in the reader's language, when the model has levels. */
  effort: string | null;
  /** True while no subscription is connected: opening leads to the settings instead. */
  connect: boolean;
  open: () => void;
};

let door: KoalaModelDoor | null = null;
let anchor: HTMLElement | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const sameDoor = (a: KoalaModelDoor | null, b: KoalaModelDoor | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.model === b.model &&
    a.effort === b.effort &&
    a.connect === b.connect &&
    a.open === b.open);

/** The model choice on screen publishes itself; `null` when it leaves. */
export function setKoalaModelDoor(next: KoalaModelDoor | null) {
  if (sameDoor(door, next)) return;
  door = next;
  changed();
}

/** The key that opens the choice: a pop-up on a wide screen hangs from it. */
export function setKoalaModelAnchor(next: HTMLElement | null) {
  if (anchor === next) return;
  anchor = next;
  changed();
}

export const useKoalaModelDoor = () =>
  useSyncExternalStore(
    subscribe,
    () => door,
    () => null,
  );
export const useKoalaModelAnchor = () =>
  useSyncExternalStore(
    subscribe,
    () => anchor,
    () => null,
  );

/** What the door holds right now, for a test that has no key on screen. */
export const koalaModelDoorForTest = () => door;
