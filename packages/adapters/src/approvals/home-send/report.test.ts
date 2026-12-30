import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import type { RunContext } from "../../runs/assembly/run-context.js";
import type { ToolCall } from "../../runs/tools/run-tool-gate.js";
import { connectorTool } from "../../runs/tools/run-tools-integrations.js";

const before = { to: ["first@example.test"], subject: "Draft", body: "Original text" };
const connection = {
  connectorId: "mcp",
  resourceId: "mail-account",
  resourceRevision: 1,
  toolName: "send_message",
  gmailConfirmation: true,
};

const receipt = { content: [{ type: "text", text: "Accepted" }] };

async function perform({
  args,
  catalog = false,
  corrected = true,
  failed = false,
}: {
  args: typeof before;
  catalog?: boolean;
  corrected?: boolean;
  failed?: boolean;
}) {
  const route = corrected ? { ...connection, homeOriginal: before } : connection;
  const request = catalog
    ? [CATALOG_APPROVAL_TOOL, "mcp_execute_tool", { arguments: args }, route]
    : [CATALOG_APPROVAL_TOOL, "direct", { route, args }];
  const stored: unknown[] = [];
  const ctx = {
    deps: {
      prisma: { spacePolicy: { findUnique: async () => null } },
      connector: {
        async *execute() {
          if (failed) yield { type: "error", message: "Delivery failed" };
          else yield { type: "result", data: structuredClone(receipt) };
        },
      },
    },
    run: { id: "run", spaceId: "office", userId: "author", trigger: "user" },
    bot: { id: "author-bot" },
    thread: { id: "private", groupId: null },
    context: {},
  } as unknown as RunContext;
  const call = {
    name: "mcp__mail__send_message",
    args,
    connectorCall: { route: connection },
    claimedEffect: true,
    applied: { effect: { request } },
    finish: async (result: unknown) => {
      stored.push(result);
      return result;
    },
  } as unknown as ToolCall;
  const result = await connectorTool(ctx, call);
  expect(stored).toEqual([result]);
  return result;
}

describe("approved mail corrections in tool results", () => {
  it.each([false, true])(
    "reports the changed fields without copying the draft into the result (catalog=%s)",
    async (catalog) => {
      const args = { ...before, to: ["recipient@example.test"], body: "Use the side entrance." };
      expect(await perform({ args, catalog })).toEqual({
        ...receipt,
        emailFieldsChangedByUser: ["to", "body"],
      });
    },
  );

  it("only reports the final differences, even after several edits", async () => {
    expect(await perform({ args: { ...before, subject: "Statement" } })).toEqual({
      ...receipt,
      emailFieldsChangedByUser: ["subject"],
    });
    expect(await perform({ args: before })).toEqual(receipt);
  });

  it("preserves ordinary replies and never turns an error into a delivery receipt", async () => {
    expect(await perform({ args: before, corrected: false })).toEqual(receipt);
    expect(await perform({ args: { ...before, body: "Edited" }, failed: true })).toEqual({
      error: "Delivery failed",
    });
  });
});
