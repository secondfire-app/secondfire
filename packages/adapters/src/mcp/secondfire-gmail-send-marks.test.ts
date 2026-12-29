import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import { hasReversingMarks } from "@secondfire/core";
import { expect, it } from "vitest";
import { buildApprovalAskBlock } from "../approvals/approval-ask.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { gmailReview, savedMailForReview } from "./secondfire-gmail-send.js";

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

it("finds the files again for a card saved with its marks drawn", async () => {
  const mail = {
    to: "a@example.com",
    subject: "Invoice",
    body: "See",
    attachments: [{ filename: "report\u202Efdp.exe" }],
  };
  const request = [
    CATALOG_APPROVAL_TOOL,
    "mcp_execute_tool",
    { arguments: mail },
    { connectorId: "mcp", resourceId: "server-1", toolName: "send_message", resourceRevision: 1 },
  ];
  const prisma = {
    user: { findUnique: async () => ({ locale: "en" }) },
    mcpServer: {
      findUnique: async () => ({ userId: "user-1" }),
      findFirst: async () => ({ endpoint: "https://gmailmcp.googleapis.com/mcp/v1", name: "Mail" }),
    },
  };
  const actor = { userId: "user-1", spaceId: "space-1" };
  const review = await gmailReview(
    {
      deps: { prisma },
      run: { userId: "user-1", trigger: "user" },
      source: { ownerStartedRun: true },
      thread: {},
      secrets: [],
    } as unknown as RunContext,
    mail,
    request,
  );
  if (!("card" in review) || !review.card) throw new Error("not reviewable");
  const card = review.card("effect-1");
  const saved = buildApprovalAskBlock("effect-1", "send_message", {}, [], {
    ownCard: () => card,
  });
  const detail = saved.kind === "ask" ? saved.detail! : "";
  expect(detail).toContain("report\\u{202e}fdp.exe");
  const found = await savedMailForReview(prisma as never, actor, "bot-1", request, detail);
  expect(found?.attachments).toEqual([{ filename: "report\u202Efdp.exe" }]);
});
