import type { AdapterContext, ConnectorTool } from "@secondfire/adapter-kit";
import type { ActionApprovalRule } from "@secondfire/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpToolFields } from "../../integrations/mcp-tool-metadata.js";

type Card = {
  text: string;
  actions: { id: string }[];
  detail?: string;
  outgoingDraft?: unknown;
  secondfireGate?: { mandatory?: true; expiresAt?: number; fingerprints?: string[] };
};
type MandatoryFixture = (options: {
  name: string;
  route?: ConnectorTool["route"];
  fields?: Partial<ConnectorTool>;
  batch?: ConnectorTool["batch"];
  readOnly?: boolean;
  readOnlyVetted?: boolean;
  outgoingDraft?: ConnectorTool["outgoingDraft"];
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
  execute: { mock: { calls: unknown[] }; mockImplementation(run: never): unknown };
  pauseRunForInput: { mock: { calls: unknown[] } };
  prisma: {
    user: { findUnique: { mockResolvedValue(value: never): unknown } };
    thread: { findUniqueOrThrow: { mockResolvedValue(value: never): unknown } };
    chatGroup: object;
    connection: { findMany: { mockResolvedValue(value: never): unknown } };
    message: { findMany: { mockImplementation(read: never): unknown } };
  };
};

const always = (matchValue: string): ActionApprovalRule => ({
  effect: "always_allow",
  matchKind: "tool",
  matchValue,
});
const shape = { items: "tools", action: "tool_slug", arguments: "arguments" };
const LETTER = { recipient_email: "ann@example.test", subject: "Hi", body: "Hello" };
const group = (...slugs: string[]) => ({
  tools: slugs.map((tool_slug) => ({ tool_slug, arguments: LETTER })),
});
const BATCH = "COMPOSIO_MULTI_EXECUTE_TOOL";
const mcp = (tool: string, endpoint: string) =>
  mcpToolFields({ name: tool, inputSchema: { type: "object", properties: {} } }, endpoint);

const mcpRoute = (toolName: string) => ({
  connectorId: "mcp",
  resourceId: "server-1",
  toolName,
  catalogGroup: "Shop payments",
});

const OFFICE = {
  id: "office",
  connectorId: "pipedream",
  provider: "microsoft_outlook",
  providerRef: "apn_1",
  displayName: "Office mail",
  status: "connected",
};

const DELICATE = [
  {
    label: "a mail connector that sends under another name",
    name: "microsoft_outlook-send-email",
    route: {
      connectorId: "pipedream",
      connectionId: "office",
      resourceId: "microsoft_outlook",
      toolName: "microsoft_outlook-send-email",
    },
    args: { to: "ann@example.test", subject: "Hi", content: "Thanks" },
  },
  {
    label: "a payment server the catalog knows by its address",
    name: "mcp__shop__create_refund",
    route: mcpRoute("create_refund"),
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
    route: mcpRoute("stripe_api_write"),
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
      f.prisma.connection.findMany.mockResolvedValue([OFFICE] as never);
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
            args: group("GMAIL_FETCH_EMAILS"),
          },
          {
            name: "stripe_list_invoices",
            fields: mcp("stripe_list_invoices", "https://mcp.stripe.com"),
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
      arguments: { body: "Hello", ...args },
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
      f.setCalls([{ args: { to: addresses(400), body: "Hello" }, executionId: "call-1" }]);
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
      expect(card!.secondfireGate).toMatchObject({ mandatory: true });
      expect(card!.secondfireGate!.fingerprints).toHaveLength(3);
    });

    it("counts the actions when their names make too long a title", async () => {
      const f = await ask(
        Array.from({ length: 30 }, (_, index) => ({
          tool_slug: `GMAIL_SEND_EMAIL_TO_CUSTOMER_${index}`,
          arguments: { to: `person-${index}@example.test`, body: "Hello" },
        })),
      );
      expect(cards(f)[0]!.text).toBe("Allow these 30 actions?");
      for (const address of addresses(30)) expect(cards(f)[0]!.detail).toContain(address);
    });

    it("writes on the card the same end its answer is held to", async () => {
      vi.stubEnv("UNATTENDED_APPROVAL_EXPIRE_AFTER_MS", String(90 * 60_000));
      const f = await ask([send({ to: ["ann@example.test"] })], {
        trigger: "routine",
        routineId: "routine-1",
      });
      const [card] = cards(f);
      const ends = card!.secondfireGate!.expiresAt!;
      const time = new Intl.DateTimeFormat("en", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      }).format(ends);
      expect(ends % 60_000).toBe(0);
      expect(card!.detail).toContain(`at ${time} UTC. After that, the action is refused.`);
    });

    it("keeps the original cards without Secondfire", async () => {
      vi.stubEnv("SECONDFIRE_PILOT", "");
      const tools = [send({ to: addresses(400) }), { arguments: {} }];
      const f = await ask(tools, { skipApprovals: false });
      const [card] = cards(f);
      expect(card!.text).toContain("…");
      expect(card!.detail).toHaveLength(4_000);
      expect(card!.detail).toContain("characters are not shown");
      expect(card!.actions.map(({ id }) => id)).toEqual(["allow", "deny"]);
      expect(card).not.toHaveProperty("secondfireGate");
    });

    it("runs once after a yes, then asks again", async () => {
      const { label: _, args, ...tool } = DELICATE[0]!;
      const f = start(PLACES[0]!, { ...tool, skipApprovals: true });
      keepCards(f);
      f.setCalls([{ args, executionId: "call-1" }]);
      await f.run();
      f.effects[0]!.status = "approved";
      await f.run();
      expect(f.execute).toHaveBeenCalledOnce();
      f.setCalls([{ args: { ...args, subject: "Again" }, executionId: "call-2" }]);
      await f.run();
      expect(f.execute).toHaveBeenCalledOnce();
      expect(cards(f)).toHaveLength(2);
    });

    /** Makes the cards the run posted readable, as the database does. */
    const keepCards = (f: ReturnType<MandatoryFixture>) =>
      f.prisma.message.findMany.mockImplementation((async ({ where }: { where?: object }) =>
        where && "runId" in where && "role" in where
          ? cards(f).map((card, index) => ({ id: `card-${index}`, blocks: [card] }))
          : []) as never);

    describe("the account", () => {
      const account = (id: string, displayName: string, providerRef = `ca_${id}`) => ({
        id,
        connectorId: "composio",
        provider: "gmail",
        providerRef,
        displayName,
        status: "connected",
      });
      const show = async (
        rows: object[],
        tools: unknown,
        options: Partial<Parameters<MandatoryFixture>[0]> = {},
      ) => {
        const route = { connectorId: "composio", toolName: BATCH };
        const f = fixture({ name: BATCH, batch: shape, route, skipApprovals: true, ...options });
        f.prisma.connection.findMany.mockResolvedValue(rows as never);
        f.setCalls([{ args: { tools }, executionId: "call-1" }]);
        await f.run();
        return f;
      };
      const refund = { tool_slug: "STRIPE_CREATE_REFUND", arguments: { charge: "ch_1" } };
      const mail = (own: object = {}) => ({
        tool_slug: "GMAIL_SEND_EMAIL",
        arguments: LETTER,
        ...own,
      });

      it("is named by the name its owner knows, for one action and in each of a group", async () => {
        const rows = [account("one", "Work mail")];
        const [alone] = cards(
          await show(rows, [{ ...mail(), tool_slug: "GMAIL_REPLY_TO_THREAD" }]),
        );
        expect(alone!.detail).toContain("Connected account: Work mail");
        const [both] = cards(await show(rows, [mail(), mail({ account: "ca_one" }), refund]));
        expect(both!.detail!.match(/Connected account: Work mail/g)).toHaveLength(2);
      });

      it("is named for a tool that belongs to one account and for a connected server", async () => {
        const outlook = DELICATE[0]!;
        const f = start(PLACES[0]!, { name: outlook.name, route: outlook.route });
        f.setCalls([{ args: outlook.args, executionId: "call-1" }]);
        await f.run();
        expect(cards(f)[0]!.detail).toContain("Connected account: Office mail");
        const stripe = DELICATE[1]!;
        const g = start(PLACES[0]!, { ...stripe });
        g.setCalls([{ args: stripe.args, executionId: "call-1" }]);
        await g.run();
        expect(cards(g)[0]!.detail).toContain("Connected account: Shop payments");
      });

      it.each([
        ["two accounts and none chosen", [account("one", "Work"), account("two", "Home")], {}],
        ["an account the server does not know", [account("one", "Work")], { account: "ca_9" }],
        ["an account by a nickname", [account("one", "Work")], { account: "work" }],
        [
          "two accounts with the same name",
          [account("one", "Mail"), account("two", "Mail")],
          { account: "ca_two" },
        ],
      ])("refuses %s and tells the bot", async (_, rows, own) => {
        const f = await show(rows, [{ ...mail(own), tool_slug: "GMAIL_REPLY_TO_THREAD" }]);
        expect(f.pauseRunForInput).not.toHaveBeenCalled();
        expect(f.results).toEqual([{ error: expect.stringMatching(/account .* cannot be named/) }]);
      });

      it("refuses a field beside the arguments and one that imitates the server's lines", async () => {
        const rows = [account("one", "Work")];
        const beside = await show(rows, [mail({ custom_auth: { token: "x" } })]);
        expect(beside.results).toEqual([{ error: expect.stringMatching(/fields beside/) }]);
        const posing = mail({ arguments: { ...LETTER, connectedAccount: "Home" } });
        const imitated = await show(rows, [posing]);
        expect(imitated.results).toEqual([{ error: expect.stringMatching(/cannot be shown/) }]);
        for (const f of [beside, imitated]) expect(f.pauseRunForInput).not.toHaveBeenCalled();
      });
    });

    describe("an email named by its code", () => {
      const text = (value: string) => Buffer.from(value).toString("base64url");
      const gmailDraft = (body: string, id = "m-1", to = "ann@example.test") => ({
        data: {
          results: [
            {
              response: {
                data: {
                  id: "r-1",
                  message: {
                    id,
                    payload: {
                      mimeType: "multipart/mixed",
                      headers: [
                        { name: "To", value: to },
                        { name: "Bcc", value: "boss@example.test" },
                        { name: "Subject", value: "Offer" },
                      ],
                      parts: [
                        { mimeType: "text/plain", body: { data: text(body) } },
                        { mimeType: "application/pdf", filename: "offer.pdf", body: { size: 9 } },
                      ],
                    },
                  },
                },
              },
            },
          ],
        },
      });
      /** The app's answers in turn; a send answers with nothing to read. */
      const sending = (slug: string, args: object, answers: unknown[]) => {
        const f = fixture({ name: BATCH, batch: shape, skipApprovals: true });
        keepCards(f);
        const sent: string[] = [];
        f.execute.mockImplementation(async function* (
          call: { args: ReturnType<typeof group> },
          { confirmCall }: AdapterContext,
        ) {
          const { tool_slug } = call.args.tools[0]!;
          // As every connector does: the last thing before the call leaves.
          const refused = await confirmCall?.(undefined).catch((error: Error) => error);
          if (refused) {
            yield { type: "error", message: refused.message };
            return;
          }
          sent.push(tool_slug);
          const answer = tool_slug === slug ? { data: "sent" } : answers.shift();
          yield answer ? { type: "result", data: answer } : { type: "error", message: "gone" };
        } as never);
        const tools = [{ tool_slug: slug, arguments: args }];
        f.setCalls([{ args: { tools }, executionId: "call-1" }]);
        return { f, sent };
      };

      const args = { draft_id: "r-1" };

      it("shows what it would send, then sends it", async () => {
        const answers = [gmailDraft("Hello Ann"), gmailDraft("Hello Ann")];
        const { f, sent } = sending("GMAIL_SEND_DRAFT", args, answers);
        await f.run();
        for (const line of [
          "Email to: ann@example.test",
          "Email bcc: boss@example.test",
          "Email subject: Offer",
          "Email attachments: offer.pdf (9 B)",
          "Hello Ann",
        ])
          expect(cards(f)[0]!.detail).toContain(line);
        expect(sent).toEqual(["GMAIL_GET_DRAFT"]);
        f.effects[0]!.status = "approved";
        await f.run();
        expect(sent).toEqual(["GMAIL_GET_DRAFT", "GMAIL_GET_DRAFT", "GMAIL_SEND_DRAFT"]);
      });

      it.each([
        ["the draft changed", () => {}, gmailDraft("Something else")],
        [
          "its card came from an older version",
          (card: Card) => delete card.secondfireGate,
          gmailDraft("Hello Ann"),
        ],
      ])("does not send it after the yes when %s, and settles the call", async (_, act, later) => {
        const { f, sent } = sending("GMAIL_SEND_DRAFT", args, [gmailDraft("Hello Ann"), later]);
        await f.run();
        act(cards(f)[0]!);
        f.effects[0]!.status = "approved";
        await f.run();
        expect(sent).not.toContain("GMAIL_SEND_DRAFT");
        expect(f.results.at(-1)).toEqual({ error: expect.stringMatching(/did not run.*changed/) });
        expect(f.effects[0]!.status).toBe("completed");
      });

      it("asks nobody when it cannot be shown", async () => {
        const { f } = sending("MAILCHIMP_SEND_CAMPAIGN", { campaign_id: "c-1" }, []);
        await f.run();
        expect(f.pauseRunForInput).not.toHaveBeenCalled();
        expect(f.results).toEqual([{ error: expect.stringMatching(/finish the send in the app/) }]);
      });
    });

    it("tells the resumed run how far a group cut short got", async () => {
      const { label: _, args, ...tool } = DELICATE[2]!;
      const f = start(PLACES[0]!, tool);
      f.setCalls([{ args, executionId: "call-1" }]);
      await f.run();
      const results = [
        { action: "GMAIL_FETCH_EMAILS", status: "done" },
        { action: "GMAIL_SEND_EMAIL", status: "uncertain" },
      ];
      Object.assign(f.effects[0]!, { status: "executing", result: { error: "Cut", results } });
      await f.run();
      expect(f.results.at(-1)).toEqual({ error: "Cut", results });
      expect(f.effects[0]!.status).toBe("uncertain");
      expect(f.execute).not.toHaveBeenCalled();
    });

    it("says on a routine's card what it waits for and that the wait ends in a refusal", async () => {
      const { label: _, args, ...tool } = DELICATE[2]!;
      for (const [locale, note] of [
        ["it-IT", "Questo lavoro aspetta il tuo sì per inviare un’email. Scadenza: "],
        ["en", "This work is waiting for your yes to send an email. Deadline: "],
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
