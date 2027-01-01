import { expect, it, vi } from "vitest";
import { buildApprovalAskBlock } from "./approval-ask.js";

it("keeps a reversing mark warning when its argument falls beyond the preview", () => {
  const block = buildApprovalAskBlock(
    "effect",
    "notes_write",
    { body: `${"x".repeat(5000)}\u202E` },
    [],
  );
  expect(block).toMatchObject({
    detail: expect.stringContaining("\\u{202e}"),
    actions: [{ id: "allow" }, { id: "deny" }],
  });
});

it("leaves the last recipient available to the mandatory card size check", () => {
  const block = buildApprovalAskBlock(
    "effect",
    "notes_share",
    { recipients: `${"x".repeat(5000)}last@example.test` },
    [],
    { mandatoryActions: ["send_email"], onceOnly: true },
  );
  expect(block).toMatchObject({
    detail: expect.stringContaining("last@example.test"),
    actions: [{ id: "allow" }, { id: "deny" }],
  });
});

it("requires a fresh decision for a scoped action when its input is cut", () => {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  try {
    const notes = (body: string) =>
      buildApprovalAskBlock(
        "effect",
        "notes_call",
        { calls: { path: "tools.notes.writeNote", input: { body } } },
        [],
        {
          batch: {
            items: "calls",
            action: "path",
            arguments: "input",
            acceptsSingle: true,
            approvalScope: {
              connectionId: "notes-1",
              connectionName: "Personal notes",
              resolve: async () => ({}),
            },
          },
        },
      );
    expect(notes("short")).toMatchObject({
      kind: "ask",
      actions: [{ id: "allow" }, { id: "always" }, { id: "deny" }],
    });
    expect(notes("x".repeat(5000))).toMatchObject({
      kind: "ask",
      actions: [{ id: "allow" }, { id: "deny" }],
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
