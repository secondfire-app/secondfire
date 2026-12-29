import type { ComposerMentionBinding } from "@secondfire/core";
import { createKeyedListeners, validateComposerMentionBindings } from "@secondfire/core";

type Draft = { text: string; bindings: readonly ComposerMentionBinding[] };
type StorageForDrafts = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Saved = { text: string; bindingRecord: string | null };

export const DRAFT_COPIES_PREFIX = "secondfire.composerCopies.";
export const draftWrites = createKeyedListeners<Draft>();
const copiesChanged = createKeyedListeners<void>();

const same = (left: Draft, right: Draft) =>
  left.text === right.text &&
  JSON.stringify(validateComposerMentionBindings(left.text, left.bindings)) ===
    JSON.stringify(validateComposerMentionBindings(right.text, right.bindings));

/** A delayed storage event may describe an older edit. Always read the current value. */
function watchStorage(keys: string[], read: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || keys.includes(event.key)) read();
  };
  const visible = () => {
    if (!document.hidden) read();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", read);
  document.addEventListener("visibilitychange", visible);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", read);
    document.removeEventListener("visibilitychange", visible);
  };
}

export function followWindowDraft(
  key: string,
  keys: string[],
  read: () => Draft,
  onChange: (text: string) => void,
) {
  // The text on screen may have cleared optimistically while the saved send awaits acceptance.
  // Compare with the last saved revision, never with an optimistically empty input.
  let saved = read();
  const here = draftWrites.subscribe(key, (value) => {
    saved = value;
  });
  const elsewhere = watchStorage(keys, () => {
    const current = read();
    if (same(current, saved)) return;
    saved = current;
    onChange(current.text);
  });
  return () => {
    here();
    elsewhere();
  };
}

export function subscribeDraftCopies(key: string, listener: () => void) {
  const here = copiesChanged.subscribe(key, listener);
  const elsewhere = watchStorage([DRAFT_COPIES_PREFIX + key], listener);
  return () => {
    here();
    elsewhere();
  };
}

export function draftCopies(key: string, storage?: StorageForDrafts): Draft[] {
  try {
    const raw = (storage ?? localStorage).getItem(DRAFT_COPIES_PREFIX + key);
    if (!raw) return [];
    const items: unknown = JSON.parse(raw);
    if (!Array.isArray(items)) return [];
    return items.flatMap((item) =>
      typeof item?.text === "string" && item.text
        ? [{ text: item.text, bindings: validateComposerMentionBindings(item.text, item.bindings) }]
        : [],
    );
  } catch {
    return [];
  }
}

function storeCopies(key: string, copies: Draft[], storage: StorageForDrafts) {
  if (copies.length) storage.setItem(DRAFT_COPIES_PREFIX + key, JSON.stringify(copies));
  else storage.removeItem(DRAFT_COPIES_PREFIX + key);
  copiesChanged.emit(key);
}

export function removeDraftCopy(key: string, copy: Draft) {
  const other = draftCopies(key).filter((item) => !same(item, copy));
  storeCopies(key, other, localStorage);
}

export function saveDraftCopy(key: string, copy: Draft, storage: StorageForDrafts) {
  if (!copy.text) return;
  const copies = draftCopies(key, storage);
  if (!copies.some((item) => same(item, copy))) storeCopies(key, [copy, ...copies], storage);
}

/** Save a displaced edit separately, never concatenate two messages or reuse a send nonce.
 * If storage is full this throws before the shared draft changes and the edit stays in memory. */
export function preserveOtherDraft(
  storage: StorageForDrafts,
  key: string,
  saved: Saved,
  editing: Draft,
  next: Draft,
  owned?: Saved,
) {
  if (
    !saved.text ||
    (owned && owned.text === saved.text && owned.bindingRecord === saved.bindingRecord)
  )
    return;
  const { text, bindingRecord } = saved;
  let bindings: ComposerMentionBinding[] = [];
  if (bindingRecord) {
    try {
      const data = JSON.parse(bindingRecord);
      if (data?.version === 1 && data.text === text)
        bindings = validateComposerMentionBindings(text, data.bindings);
    } catch {
      // Keep the text even if a partial record cannot identify a mention.
    }
  }
  const other = { text, bindings };
  if (!same(other, editing) && !same(other, next)) saveDraftCopy(key, other, storage);
}
