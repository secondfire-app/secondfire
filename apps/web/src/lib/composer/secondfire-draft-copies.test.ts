// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  beginComposerDraftSubmission,
  clearComposerDrafts,
  composerDraftStorageKey,
  forgetUnsavedDrafts,
  hasUnsentComposerDraft,
  readComposerDraft,
  readComposerDraftBindings,
  settleComposerDraftSubmission,
  subscribeComposerDraftReplaced,
  writeComposerDraft,
} from "./composer-draft";
import { DRAFT_COPIES_PREFIX, draftCopies } from "./secondfire-draft-copies";

const thread = "bot:quotes:office";
const mention = (id: string) => [
  { start: 0, end: 4, mention: { kind: "bot" as const, id, name: "Lee" } },
];
const original = { text: "@Lee", bindings: mention("one") };
afterEach(() => {
  clearComposerDrafts();
  vi.restoreAllMocks();
});

it("keeps a second version even when only the recipient of a mention changed", () => {
  writeComposerDraft(thread, "@Lee", undefined, mention("two"));
  writeComposerDraft(thread, "@Lee tomorrow", undefined, original.bindings, original);
  expect(readComposerDraft(thread)).toBe("@Lee tomorrow");
  expect(readComposerDraftBindings(thread)).toEqual(original.bindings);
  expect(draftCopies(thread)).toEqual([{ text: "@Lee", bindings: mention("two") }]);
  writeComposerDraft(thread, "");
  expect(hasUnsentComposerDraft()).toBe(true);
  forgetUnsavedDrafts({ botId: "quotes" });
  expect(draftCopies(thread)).toEqual([]);
  expect(hasUnsentComposerDraft()).toBe(false);
});

it("keeps the other window's version when a stale edit is followed by a send", () => {
  writeComposerDraft(thread, "Latest");
  writeComposerDraft(thread, "My change", undefined, [], { text: "My draft", bindings: [] });
  const send = beginComposerDraftSubmission(thread, "My change");
  settleComposerDraftSubmission(thread, send, true);
  expect(readComposerDraft(thread)).toBe("");
  expect(draftCopies(thread).map((copy) => copy.text)).toEqual(["Latest"]);
  clearComposerDrafts();
  expect(draftCopies(thread)).toEqual([]);
});

it("does not restore an optimistic send on focus or preserve it as a conflict", () => {
  const replace = vi.fn();
  const unsubscribe = subscribeComposerDraftReplaced(thread, replace);
  try {
    writeComposerDraft(thread, "First");
    const send = beginComposerDraftSubmission(thread, "First");
    window.dispatchEvent(new Event("focus"));
    expect(replace).not.toHaveBeenCalled();
    writeComposerDraft(thread, "Second", undefined, [], { text: "", bindings: [] });
    settleComposerDraftSubmission(thread, send, true);
    expect(draftCopies(thread)).toEqual([]);
    expect(readComposerDraft(thread)).toBe("Second");
  } finally {
    unsubscribe();
  }
});

it("leaves the other draft on disk when there is no space to preserve a copy", () => {
  writeComposerDraft(thread, "Latest");
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith(DRAFT_COPIES_PREFIX)) throw new Error("quota");
    write.call(this, key, value);
  });
  writeComposerDraft(thread, "Here", undefined, [], { text: "Old", bindings: [] });
  expect(readComposerDraft(thread)).toBe("Here");
  expect(localStorage.getItem(composerDraftStorageKey(thread))).toBe("Latest");
});
