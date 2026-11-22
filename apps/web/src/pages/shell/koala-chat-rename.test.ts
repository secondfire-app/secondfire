import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String }), Trans: () => null }));

const { koalaChatMayRename } = await import("./koala-chat-actions");

/**
 * Koala fork, 22/11/2026: «Rinomina» appeared on a chat a colleague shared with you; the server
 * refuses it (koala-chats-service `own`: only who opened the chat, never a read-only one). The
 * menu offers it by the same rule.
 */
describe("who may rename a chat", () => {
  it("is who opened it, while it can be written", () => {
    expect(koalaChatMayRename({ owned: true, readOnly: false })).toBe(true);
  });

  it("is never someone the chat was shared with", () => {
    expect(koalaChatMayRename({ owned: false, readOnly: false })).toBe(false);
    expect(koalaChatMayRename({ owned: false, readOnly: true })).toBe(false);
  });

  it("is nobody on a read-only chat, not even who opened it", () => {
    expect(koalaChatMayRename({ owned: true, readOnly: true })).toBe(false);
  });
});
