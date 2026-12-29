import type { ConnectorTool } from "@secondfire/adapter-kit";
import type { ActionApprovalRule } from "@secondfire/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpToolFields } from "../../integrations/mcp-tool-metadata.js";

type Card = { actions: { id: string }[]; detail?: string };
type MandatoryFixture = (options: {
  name: string;
  route?: ConnectorTool["route"];
  fields?: Partial<ConnectorTool>;
  batch?: ConnectorTool["batch"];
  readOnly?: boolean;
  readOnlyVetted?: boolean;
  declaredReads?: string[];
  rules?: ActionApprovalRule[];
  skipApprovals?: boolean;
  autoReview?: boolean;
  trigger?: string;
  routineId?: string;
}) => {
  setCalls(calls: { args: Record<string, unknown>; executionId: string }[]): void;
  run(): Promise<void>;
  effects: { status: string }[];
  execute: { mock: { calls: unknown[] } };
  pauseRunForInput: { mock: { calls: unknown[] } };
  prisma: {
    user: { findUnique: { mockResolvedValue(value: never): unknown } };
    thread: { findUniqueOrThrow: { mockResolvedValue(value: never): unknown } };
    chatGroup: object;
  };
};

const always = (matchValue: string): ActionApprovalRule => ({
  effect: "always_allow",
  matchKind: "tool",
  matchValue,
});
const shape = { items: "tools", action: "tool_slug", arguments: "arguments" };
const group = (...slugs: string[]) => ({
  tools: slugs.map((tool_slug) => ({ tool_slug, arguments: {} })),
});
const BATCH = "COMPOSIO_MULTI_EXECUTE_TOOL";
const mcp = (tool: string, endpoint: string) =>
  mcpToolFields({ name: tool, inputSchema: { type: "object", properties: {} } }, endpoint);

const DELICATE = [
  {
    label: "a mail connector that sends under another name",
    name: "microsoft_outlook-reply-to-message",
    route: {
      connectorId: "pipedream",
      connectionId: "office",
      resourceId: "microsoft_outlook",
      toolName: "microsoft_outlook-reply-to-message",
    },
    args: { id: "message-1" },
  },
  {
    label: "a payment server the catalog knows by its address",
    name: "mcp__shop__create_refund",
    route: { connectorId: "mcp", resourceId: "server-1", toolName: "create_refund" },
    fields: mcp("create_refund", "https://mcp.stripe.com"),
    args: { id: "payment-1" },
  },
  {
    label: "a group of actions where only one sends",
    name: BATCH,
    batch: shape,
    saved: ["GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"],
    args: group("GMAIL_FETCH_EMAILS", "GMAIL_SEND_EMAIL"),
  },
  {
    label: "a group that hides what it runs",
    name: BATCH,
    batch: shape,
    args: { tools: JSON.stringify(group("GMAIL_SEND_EMAIL").tools) },
  },
];

const PLACES = [
  { place: "chat", trigger: "user" },
  { place: "group", trigger: "user" },
  { place: "routine", trigger: "routine", routineId: "routine-1" },
];

export function mandatoryActionTests(fixture: MandatoryFixture) {
  describe("mandatory confirmations of app actions", () => {
    beforeEach(() => {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "");
    });
    afterEach(() => vi.unstubAllEnvs());

    const start = (
      { place, ...run }: (typeof PLACES)[number],
      options: Parameters<MandatoryFixture>[0],
    ) => {
      const f = fixture({ ...options, ...run });
      if (place === "group") {
        const thread = { id: "thread-1", groupId: "group-1" };
        f.prisma.thread.findUniqueOrThrow.mockResolvedValue(thread as never);
        Object.assign(f.prisma.chatGroup, { findUnique: async () => null });
      }
      return f;
    };
    const cards = (f: ReturnType<MandatoryFixture>) =>
      (f.pauseRunForInput.mock.calls as [{ blocks: Card[] }][]).map(([{ blocks }]) => blocks[0]!);

    describe.each(PLACES)("in a $place", (place) => {
      it.each(DELICATE)("asks for $label", async ({ label: _, args, saved, ...tool }) => {
        const rules = (saved ?? [tool.name]).map(always);
        for (const mode of [{ rules }, { rules, skipApprovals: true }, { autoReview: true }]) {
          const f = start(place, { ...tool, ...mode });
          f.setCalls([{ args, executionId: "call-1" }]);
          await f.run();
          expect(f.execute).not.toHaveBeenCalled();
          expect(cards(f)).toHaveLength(1);
          expect(cards(f)[0]!.actions.map(({ id }) => id)).toEqual(["allow", "deny"]);
        }
      });

      it("asks nothing more for the reads of the same connector", async () => {
        const reads = [
          {
            name: "microsoft_outlook-find-email",
            readOnly: true,
            readOnlyVetted: true,
            args: { id: "message-1" },
          },
          {
            name: BATCH,
            batch: shape,
            declaredReads: ["GMAIL_FETCH_EMAILS"],
            args: group("GMAIL_FETCH_EMAILS"),
          },
        ];
        for (const { args, ...tool } of reads) {
          const f = start(place, { ...tool, skipApprovals: true });
          f.setCalls([{ args, executionId: "call-1" }]);
          await f.run();
          expect(f.pauseRunForInput).not.toHaveBeenCalled();
          expect(f.execute).toHaveBeenCalledOnce();
        }
      });
    });

    it("runs once after a yes, then asks again", async () => {
      const { label: _, args, ...tool } = DELICATE[0]!;
      const f = fixture({ ...tool, skipApprovals: true });
      f.setCalls([{ args, executionId: "call-1" }]);
      await f.run();
      f.effects[0]!.status = "approved";
      await f.run();
      expect(f.execute).toHaveBeenCalledOnce();
      f.setCalls([{ args: { id: "message-2" }, executionId: "call-2" }]);
      await f.run();
      expect(f.execute).toHaveBeenCalledOnce();
      expect(cards(f)).toHaveLength(2);
    });

    it("says on a routine's card what it waits for and that the wait ends in a refusal", async () => {
      const { label: _, args, ...tool } = DELICATE[2]!;
      for (const [locale, note] of [
        [
          "it-IT",
          "Questo lavoro aspetta il tuo sì per inviare un’email. Se nessuno risponde entro 30 minuti, l’azione viene rifiutata.",
        ],
        [
          "en",
          "This work is waiting for your yes to send an email. If nobody answers within 30 minutes, the action is refused.",
        ],
      ]) {
        const f = start(PLACES[2]!, { ...tool, skipApprovals: true });
        f.prisma.user.findUnique.mockResolvedValue({ locale } as never);
        f.setCalls([{ args, executionId: "call-1" }]);
        await f.run();
        expect(cards(f)[0]!.detail).toMatch(new RegExp(`^${note}`));
      }
    });
  });
}
