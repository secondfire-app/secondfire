import { describe, expect, it } from "vitest";
import { selectorBlocksBackup } from "./secondfire-model-backup.js";

describe("selectorBlocksBackup", () => {
  it("starts a backup only when the read succeeded and the selector is explicitly off", () => {
    expect(selectorBlocksBackup({ ok: false, value: null })).toBe(true);
    expect(selectorBlocksBackup({ ok: true, value: null })).toBe(true);
    expect(selectorBlocksBackup({ ok: true, value: { composerModelPicker: null } })).toBe(true);
    expect(selectorBlocksBackup({ ok: true, value: { composerModelPicker: true } })).toBe(true);
    expect(selectorBlocksBackup({ ok: true, value: { composerModelPicker: false } })).toBe(false);
  });
});
