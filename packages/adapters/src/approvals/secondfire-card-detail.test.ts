import { expect, it } from "vitest";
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
