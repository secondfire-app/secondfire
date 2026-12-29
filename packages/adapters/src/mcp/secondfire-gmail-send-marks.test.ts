import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import { hasReversingMarks } from "@secondfire/core";
import { expect, it } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import { gmailReview } from "./secondfire-gmail-send.js";

// The files are read after the card shows, so the card itself must already carry their names.
it("puts attachment names, marks included, in the detail the card is built from", async () => {
  const ctx = {
    deps: {
      prisma: {
        mcpServer: { findUnique: async () => ({ userId: "user-1" }) },
        user: { findUnique: async () => ({ locale: "en" }) },
      },
    },
    run: { userId: "user-1", trigger: "user" },
    source: { ownerStartedRun: true },
    thread: {},
    secrets: [],
  } as unknown as RunContext;
  const review = await gmailReview(
    ctx,
    {
      to: "a@example.com",
      subject: "Invoice",
      body: "See",
      attachments: [{ filename: "report\u202Efdp.exe" }],
    },
    [
      CATALOG_APPROVAL_TOOL,
      "mcp_execute_tool",
      {},
      { connectorId: "mcp", resourceId: "server-1", toolName: "send_message" },
    ],
  );
  if (!("card" in review) || !review.card) throw new Error("not reviewable");
  expect(hasReversingMarks(review.card("effect-1").detail!)).toBe(true);
});
