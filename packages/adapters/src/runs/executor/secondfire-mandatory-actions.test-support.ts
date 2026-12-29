import type { ConnectorTool } from "@secondfire/adapter-kit";
import type { ActionApprovalRule } from "@secondfire/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpToolFields } from "../../integrations/mcp-tool-metadata.js";

type Card = {
  text: string;
  actions: { id: string }[];
  detail?: string;
  secondfireGate?: { mandatory?: true; expiresAt?: number };
};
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
  results: unknown[];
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
    label: "an operation of a known app that no list names",
    name: "stripe_api_write",
    route: { connectorId: "mcp", resourceId: "server-1", toolName: "stripe_api_write" },
    fields: mcp("stripe_api_write", "https://mcp.stripe.com"),
    readOnly: false,
    args: { path: "/v1/anything" },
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
          {
            name: "stripe_something_new",
            fields: { ...mcp("stripe_something_new", "https://mcp.stripe.com"), readOnly: true },
            args: {},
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

    const addresses = (count: number, domain = "example.test") =>
      Array.from({ length: count }, (_, index) => `person-${index}@${domain}`);
    const send = (args: Record<string, unknown>) => ({
      tool_slug: "GMAIL_REPLY_TO_THREAD",
      arguments: args,
    });
    const ask = async (tools: unknown, options: Partial<Parameters<MandatoryFixture>[0]> = {}) => {
      const f = fixture({ name: BATCH, batch: shape, skipApprovals: true, ...options });
      f.setCalls([{ args: { tools }, executionId: "call-1" }]);
      await f.run();
      expect(f.execute).not.toHaveBeenCalled();
      return f;
    };

    it.each([
      [
        "71 actions with a payment last",
        [
          ...Array.from({ length: 70 }, (_, index) => ({
            tool_slug: "GOOGLECALENDAR_CREATE_EVENT",
            arguments: { title: `Appointment number ${index}`, room: "A long enough room name" },
          })),
          { tool_slug: "STRIPE_CREATE_REFUND", arguments: { charge: "ch_1", amount: 900 } },
        ],
        /too large/,
      ],
      [
        "a long list in the first of two actions",
        [send({ to: addresses(400), body: "Hello" }), send({ to: ["last@example.test"] })],
        /too large/,
      ],
      ["an entry without a name", [send({}), { arguments: {} }], /does not name an action/],
      ["an entry with a name nobody can read", [{ tool_slug: "…" }], /does not name an action/],
      ["entries it cannot read", JSON.stringify([send({})]), /does not name an action/],
      [
        "a group inside the group",
        [{ tool_slug: BATCH, arguments: { tools: [send({})] } }],
        /runs another group/,
      ],
      [
        "a group hidden in the arguments",
        [{ tool_slug: "ANY_WRAPPER", arguments: JSON.stringify({ calls: [{ path: "a.b" }] }) }],
        /runs another group/,
      ],
      ["arguments it cannot read", [{ ...send({}), arguments: "to: ann" }], /cannot be shown/],
      ["an email in one encoded field", [send({ raw: "VG86IGFubg==" })], /cannot be shown/],
    ])("refuses a group with %s and asks nobody", async (_, tools, reason) => {
      const f = await ask(tools);
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
      expect(f.results).toEqual([{ error: expect.stringMatching(reason) }]);
      // It counts as no denial, so the bot can send the same work in smaller requests.
      expect(f.effects.map(({ status }) => status)).toEqual(["completed"]);
      f.setCalls([
        { args: { tools: [send({ to: ["last@example.test"] })] }, executionId: "call-2" },
      ]);
      await f.run();
      expect(cards(f)).toHaveLength(1);
    });

    it("refuses a single action whose recipients do not fit", async () => {
      const f = fixture({ name: "gmail-reply-to-thread", skipApprovals: true });
      f.setCalls([{ args: { to: addresses(400) }, executionId: "call-1" }]);
      await f.run();
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
      expect(f.results).toEqual([{ error: expect.stringMatching(/too large/) }]);
    });

    it("shows every action whole and says how much of a long text it shows", async () => {
      const to = addresses(30);
      const f = await ask([
        send({ to, subject: "Offer", body: "word ".repeat(2_000) }),
        { tool_slug: "GMAIL_DELETE_MESSAGE", arguments: { message_id: "message-9" } },
        { tool_slug: "STRIPE_CREATE_REFUND", arguments: { charge: "ch_1", amount: 900 } },
      ]);
      const [card] = cards(f);
      for (const shown of [to.join(", "), "Offer", "message-9", "ch_1", "900"])
        expect(card!.detail).toContain(shown);
      expect(card!.detail).toContain("[Only the first 1000 of 10000 characters are shown.]");
      expect(card!.detail!.length).toBeLessThanOrEqual(4_000);
      expect(card!.detail).not.toContain("…");
      expect(card!.secondfireGate).toEqual({ mandatory: true });
    });

    it("counts the actions when their names make too long a title", async () => {
      const f = await ask(
        Array.from({ length: 30 }, (_, index) => ({
          tool_slug: `GMAIL_SEND_EMAIL_TO_CUSTOMER_${index}`,
          arguments: { to: `person-${index}@example.test` },
        })),
      );
      expect(cards(f)[0]!.text).toBe("Allow these 30 actions?");
      for (const address of addresses(30)) expect(cards(f)[0]!.detail).toContain(address);
    });

    it("says on the card until when an answer counts", async () => {
      vi.stubEnv("UNATTENDED_APPROVAL_EXPIRE_AFTER_MS", "60000");
      const f = await ask([send({ to: ["ann@example.test"] })], {
        trigger: "routine",
        routineId: "routine-1",
      });
      const left = cards(f)[0]!.secondfireGate!.expiresAt! - Date.now();
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(60_000);
    });

    it("keeps the original cards without Secondfire", async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "");
      const tools = [send({ to: addresses(400) }), { arguments: {} }];
      const f = await ask(tools, { skipApprovals: false });
      const [card] = cards(f);
      expect(card!.text).toContain("…");
      expect(card!.detail).toHaveLength(4_001);
      expect(card).not.toHaveProperty("secondfireGate");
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
