import type { ConnectorCall, ConnectorTool } from "@secondfire/adapter-kit";
import type { ActionApprovalRule } from "@secondfire/core";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { mcpToolFields } from "../../integrations/mcp-tool-metadata.js";
import { mcpPermissionTools } from "../../mcp/mcp-tool-permissions.js";
import { McpSession } from "../../mcp/mcp-transport.js";
import { callRemoteMcpTool } from "../../mcp/remote-mcp.js";
import { messagesFor } from "../../mcp/secondfire-gmail.js";
import { checkSend, correctMail } from "../../mcp/secondfire-gmail-send.js";

type GmailFixture = (options: {
  name: string;
  route: ConnectorTool["route"];
  fields: Partial<ConnectorTool>;
  skipApprovals: boolean;
  autoReview?: boolean;
  rules?: ActionApprovalRule[];
  catalogPrefix?: string;
  trigger?: string;
  routineId?: string;
  inbox?: boolean;
}) => {
  setCalls(calls: { name?: string; args: Record<string, unknown>; executionId: string }[]): void;
  run(): Promise<void>;
  effects: { status: string; request: unknown }[];
  execute: { mock: { calls: [ConnectorCall][] } };
  pauseRunForInput: { mock: { calls: unknown[] } };
  results: unknown[];
  prisma: {
    mcpServer: { findUnique: { mockResolvedValue(value: { userId: string | null }): unknown } };
    user: object;
    botEmailAddress: { findUnique: { mockResolvedValue(value: unknown): unknown } };
  };
};

const endpoint = "https://gmailmcp.googleapis.com/mcp/v1";
const name = "mcp__mail__send_message";
const args = {
  to: ["one@example.test", "two@example.test"],
  cc: ["copy@example.test"],
  bcc: ["hidden@example.test"],
  subject: "Meeting",
  body: `${"a".repeat(5000)}end`,
  attachments: [{ filename: "notes.txt", data: "YWJj" }],
};
const fields = mcpToolFields(
  {
    name: "send_message",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
  },
  endpoint,
);
const route = {
  connectorId: "mcp",
  resourceId: "mail",
  resourceRevision: 1,
  toolName: "send_message",
};

export function gmailSendTests(fixture: GmailFixture) {
  describe("Gmail send confirmation", () => {
    it.each([null, "another-user"])("refuses a connection owned by %s", async (userId) => {
      const f = fixture({ name, fields, route, skipApprovals: true });
      f.prisma.mcpServer.findUnique.mockResolvedValue({ userId });
      f.setCalls([{ args, executionId: "first" }]);
      await f.run();
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
      expect(f.execute).not.toHaveBeenCalled();
      expect(f.results[0]).toMatchObject({ error: expect.stringContaining("your own Gmail") });
    });

    it("identifies the conversation and message before approving a reply", async () => {
      const f = fixture({ name, fields, route, skipApprovals: true });
      f.setCalls([
        {
          args: { ...args, replyThreadId: "thread-7", replyToMessageId: "message-9" },
          executionId: "reply",
        },
      ]);
      await f.run();
      expect(f.pauseRunForInput).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [
            expect.objectContaining({
              detail: expect.stringMatching(
                /Reply to an existing conversation.*thread-7.*message-9/s,
              ),
            }),
          ],
        }),
      );
    });

    it("says how large an attachment is", async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      onTestFinished(() => void vi.unstubAllEnvs());
      const f = fixture({
        name,
        fields,
        skipApprovals: true,
        route: { ...route, catalogGroup: "Mail" },
      });
      f.setCalls([{ args, executionId: "first" }]);
      await f.run();
      expect(f.pauseRunForInput).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [expect.objectContaining({ detail: expect.stringContaining("notes.txt (3 B)") })],
        }),
      );
    });

    it.each([false, true])(
      "asks once with complete content even under standing rules (catalog %s)",
      async (catalog) => {
        const f = fixture({
          name,
          route,
          fields,
          skipApprovals: !catalog,
          autoReview: catalog,
          rules: [{ effect: "always_allow", matchKind: "tool", matchValue: name }],
          catalogPrefix: catalog ? "connectors" : undefined,
        });
        const call = {
          executionId: "call-1",
          ...(catalog
            ? {
                name: "connectors_execute_tool",
                args: { id: "mail:send_message", arguments: args },
              }
            : { args }),
        };
        f.setCalls([call]);
        await f.run();
        expect(f.execute).not.toHaveBeenCalled();
        const cards = f.pauseRunForInput.mock.calls as unknown as [
          { blocks: { actions: { id: string }[]; detail: string }[] },
        ][];
        const card = cards[0]![0].blocks[0]!;
        expect(card.actions.map((a) => a.id)).toEqual(["allow", "deny"]);
        for (const field of [
          ...args.to,
          ...args.cc,
          ...args.bcc,
          args.subject,
          args.body,
          "notes.txt",
        ])
          expect(card.detail).toContain(field);
        f.effects[0]!.status = "approved";
        await f.run();
        expect(f.execute).toHaveBeenCalledOnce();
        const session = new McpSession();
        vi.spyOn(session.client, "connect").mockResolvedValue();
        const send = vi.spyOn(session.client, "callTool").mockResolvedValue({ content: [] });
        await session.connectRemote({ url: endpoint, transport: "sse", allowLegacySse: true });
        try {
          const approved = f.execute.mock.calls[0]![0].args;
          await session.callTool("send_message", approved);
          await expect(session.callTool("send_message", approved)).rejects.toThrow();
          expect(send).toHaveBeenCalledOnce();
        } finally {
          await session.close();
        }
      },
    );

    it.each([false, true])(
      "replays the corrected email, never the older turn (catalog %s)",
      async (catalog) => {
        const first = {
          to: ["one@example.test"],
          subject: "Plan",
          body: "Monday",
          attachments: args.attachments,
        };
        const f = fixture({
          name,
          fields,
          route,
          skipApprovals: true,
          catalogPrefix: catalog ? "connectors" : undefined,
        });
        f.setCalls([
          {
            executionId: "earlier",
            ...(catalog
              ? {
                  name: "connectors_execute_tool",
                  args: { id: "mail:send_message", arguments: first },
                }
              : { args: first }),
          },
        ]);
        await f.run();
        const effect = f.effects[0]!;
        const changes = { subject: "Review", body: "Tuesday" };
        const saved = correctMail(effect.request, changes, await messagesFor());
        expect(saved).toBeDefined();
        effect.request = saved!.request;
        effect.status = "approved";
        await f.run();
        expect(f.execute).toHaveBeenCalledOnce();
        const call = f.execute.mock.calls[0]![0];
        expect(call.args).toEqual({ ...first, ...changes });
        const origin = new URL(endpoint).origin;
        expect(checkSend(origin, "send_message", first)).toBeUndefined();
        expect(checkSend(origin, "send_message", call.args)).toEqual({ ...first, ...changes });
        expect(checkSend(origin, "send_message", call.args)).toBeUndefined();
      },
    );

    it("asks for each send even when the bot may already email every recipient", async () => {
      const f = fixture({
        name,
        fields,
        route,
        skipApprovals: true,
        inbox: true,
        rules: [
          { effect: "always_allow", matchKind: "tool", matchValue: name },
          { effect: "always_allow", matchKind: "tool", matchValue: "send_email" },
        ],
      });
      const recipients = [...args.to, ...args.cc, ...args.bcc];
      Object.assign(f.prisma.user, {
        findUnique: async () => ({
          email: "owner@example.test",
          emailVerified: true,
          botEmailDailyLimit: 10,
          botEmailOwnerApprovals: true,
          botEmailAllowedRecipients: recipients,
        }),
      });
      f.prisma.botEmailAddress.findUnique.mockResolvedValue({
        name: "assistant",
        allowedRecipients: recipients,
        bot: { spaceId: "space-1", userId: "user-1" },
      });
      f.setCalls([{ args, executionId: "first" }]);
      await f.run();
      expect(f.execute).not.toHaveBeenCalled();
      const cards = f.pauseRunForInput.mock.calls as unknown as [
        { blocks: Record<string, unknown>[] },
      ][];
      expect(cards).toHaveLength(1);
      const card = cards[0]![0].blocks[0]!;
      expect(card).not.toHaveProperty("emailRecipients");
      expect((card.actions as { id: string }[]).map((a) => a.id)).toEqual(["allow", "deny"]);
    });

    it.each(["to", "cc", "bcc", "subject", "body", "attachments"] as const)(
      "asks again after a change to %s",
      async (key) => {
        const catalog = key === "attachments";
        const f = fixture({
          name,
          fields,
          route,
          skipApprovals: true,
          catalogPrefix: catalog ? "connectors" : undefined,
        });
        const send = (message: Record<string, unknown>, executionId: string) =>
          f.setCalls([
            catalog
              ? {
                  name: "connectors_execute_tool",
                  args: { id: "mail:send_message", arguments: message },
                  executionId,
                }
              : { args: message, executionId },
          ]);
        send(args, "first");
        await f.run();
        expect(f.execute).not.toHaveBeenCalled();
        f.effects[0]!.status = "approved";
        const changed = {
          ...args,
          [key]:
            key === "attachments"
              ? [{ filename: "notes.txt", data: "ZGVm" }]
              : typeof args[key] === "string"
                ? "Updated"
                : ["changed@example.test"],
        };
        send(changed, "second");
        await f.run();
        expect(f.execute).not.toHaveBeenCalled();
        expect(f.pauseRunForInput).toHaveBeenCalledTimes(2);
      },
    );

    it.each(["messaging", "bot_message", "helper", "webhook"])(
      "refuses unattended %s sends",
      async (trigger) => {
        const f = fixture({ name, fields, route, trigger, skipApprovals: true });
        f.setCalls([{ args, executionId: "first" }]);
        await f.run();
        expect(f.execute).not.toHaveBeenCalled();
        expect(f.pauseRunForInput).not.toHaveBeenCalled();
        expect(f.results[0]).toMatchObject({ error: expect.stringContaining("draft") });
      },
    );

    it("rejects a mutable Gmail draft without exposing an incomplete card", async () => {
      const f = fixture({ name, fields, route, skipApprovals: true });
      f.setCalls([{ args: { draftId: "mutable" }, executionId: "first" }]);
      await f.run();
      expect(f.execute).not.toHaveBeenCalled();
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
      expect(f.results[0]).toMatchObject({ error: expect.stringContaining("review") });
    });

    it("excludes only Gmail sends from standing permission settings", () => {
      const tools = ["send_message", "create_draft", "get_thread", "search_threads"].map(
        (name) => ({ name, inputSchema: { type: "object" as const } }),
      );
      const list = (endpoint: string) =>
        mcpPermissionTools({ slug: "mail", transport: "streamable_http", endpoint }, tools).map(
          (t) => t.name,
        );
      expect(list(endpoint)).toEqual(tools.slice(1).map((t) => t.name));
      expect(list("https://mail.example.test")).toEqual(tools.map((t) => t.name));
    });

    it("blocks indirect remote calls before connecting", async () => {
      const fetch = vi.fn(async () => new Response(null, { status: 403 }));
      await expect(
        callRemoteMcpTool(
          {
            endpoint: "https://gmailmcp.googleapis.com./mcp",
            fetch,
            resolveHostname: async () => [],
          },
          "send_message",
          args,
        ),
      ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      expect(fetch).not.toHaveBeenCalled();
    });

    it("keeps a routine waiting for the owner", async () => {
      const f = fixture({
        name,
        fields,
        route,
        trigger: "routine",
        routineId: "routine-1",
        skipApprovals: true,
      });
      f.setCalls([{ args, executionId: "first" }]);
      await f.run();
      expect(f.execute).not.toHaveBeenCalled();
      expect(f.pauseRunForInput).toHaveBeenCalledOnce();
    });
  });
}
