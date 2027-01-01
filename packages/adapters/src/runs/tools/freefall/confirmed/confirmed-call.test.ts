import type { ConnectorEvent, ConnectorTool } from "@secondfire/adapter-kit";
import type { MessageBlock } from "@secondfire/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApprovalCardOptions } from "../../../../approvals/approval-ask.js";
import { composioSessionToolBatch } from "../../../../providers/integration/composio/composio-batch.js";
import { ComposioConnector } from "../../../../providers/integration/composio/composio-connector.js";
import type { RunContext } from "../../../assembly/run-context.js";
import type { ToolCall } from "../../run-tool-gate.js";
import { completeCard } from "../complete-card.js";
import { mandatoryActions } from "../mandatory-actions.js";
import { UNSHOWABLE } from "../mandatory-actions.prompt.js";
import { confirmedCall, rememberGate } from "./confirmed-call.js";
import { settleGroup } from "./group-progress.js";
import { COMPOSIO_MAIL, FakeMailboxes } from "./mail-apps.test-support.js";

const BATCH = "COMPOSIO_MULTI_EXECUTE_TOOL";
type Ask = Extract<MessageBlock, { kind: "ask" }>;
type Entry = [action: string, args: Record<string, unknown>];

const OFFER = {
  version: 1,
  to: "ann@example.test",
  subject: "Offer",
  body: "Hello Ann",
  files: [{ name: "offer.pdf", size: 24_000 }],
  thread: "conversation-1",
};
const LETTER = { recipient_email: "ann@example.test", subject: "Hi", body: "Hello" };

/** One run with the real connector, a fake provider and the cards a database would keep. */
function start({ editable = false } = {}) {
  const mail = new FakeMailboxes();
  mail.drafts.set("draft-1", { ...OFFER });
  mail.drafts.set("draft-2", { ...OFFER, to: "bob@example.test", thread: "conversation-2" });
  const connector = new ComposioConnector({ client: mail.client() });
  const disk = new Map([["report.pdf", "first bytes"]]);
  const row = (id: string, app: string, displayName: string) => ({
    id,
    connectorId: "composio",
    externalId: app,
    providerRef: `ca_${app}`,
    displayName,
  });
  const connections = [row("one", "gmail", "Work mail"), row("two", "outlook", "Office")];
  const cards: { effect: string; block: Ask; status: string; result?: unknown }[] = [];
  const prisma = {
    user: { findUnique: async () => ({ locale: "en" }) },
    spacePolicy: { findUnique: async () => null },
    message: {
      findMany: async () => cards.map(({ block }, id) => ({ id: `m-${id}`, blocks: [block] })),
    },
    externalEffect: {
      findMany: async ({ where }: { where: { status: { in: string[] } } }) =>
        cards
          .filter(({ status }) => where.status.in.includes(status))
          .map(({ effect }) => ({ id: effect, runId: "run-1" })),
      findUnique: async ({ where }: { where: { id: string } }) =>
        cards.find(({ effect }) => effect === where.id),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: object;
      }) => {
        const found = cards.find(
          (card) => card.effect === where.id && card.status === where.status,
        );
        if (found) Object.assign(found, data);
        return { count: found ? 1 : 0 };
      },
    },
  };
  const context = {
    operationId: "operation-1",
    traceId: "trace-1",
    signal: new AbortController().signal,
    spaceId: "space-1",
    userId: "user-1",
    connectedConnections: connections,
  };
  const ctx = {
    deps: {
      prisma,
      connector,
      sandbox: {
        readFile: async (_computer: unknown, path: string) => {
          const text = disk.get(path.split("/").at(-1)!);
          if (text === undefined) throw new Error("missing");
          return Buffer.from(text);
        },
      },
    },
    run: { spaceId: "space-1", userId: "user-1", trigger: "user" },
    runId: "run-1",
    bot: { id: "bot-1" },
    secrets: [],
    context,
    computer: { available: true, mode: "dedicated", get: async () => ({}) },
  } as unknown as RunContext;

  const tool = {
    name: BATCH,
    batch: composioSessionToolBatch(BATCH),
    route: { connectorId: "composio", toolName: BATCH },
  } as ConnectorTool;

  const prepare = (entries: Entry[], effect: string) => {
    const args = {
      tools: entries.map(([tool_slug, own]) => ({ tool_slug, arguments: own })),
    };
    const connectorCall = { tool: BATCH, args, executionId: effect, route: tool.route };
    const call = { name: BATCH, args, connectorCall, applied: { effect: { id: effect } } };
    const card: ApprovalCardOptions = {
      batch: tool.batch,
      onceOnly: true,
      allowOutgoingDraft: editable,
      mandatoryActions: mandatoryActions(BATCH, tool, args),
    };
    return { call: call as unknown as ToolCall, card };
  };

  return {
    connector,
    mail,
    disk,
    connections,
    cards,
    context,
    prisma: prisma as never,
    /** Shows the card, or says why it cannot be shown. */
    async ask(entries: Entry[], effect = "effect-1"): Promise<Ask> {
      const { call, card } = prepare(entries, effect);
      const complete = await completeCard(ctx, effect, call, card);
      if ("problem" in complete) throw new Error(UNSHOWABLE[complete.problem]);
      const { block, ...known } = complete;
      const shown = { ...block, secondfireGate: { mandatory: true as const, ...known } };
      cards.push({ effect, block: shown, status: "intended" });
      return shown;
    },
    /** Runs the call as the resumed turn does after a yes. */
    async run(
      entries: Entry[],
      effect = "effect-1",
      signal: AbortSignal = context.signal,
    ): Promise<unknown> {
      const { call, card } = prepare(entries, effect);
      rememberGate(call, card, tool);
      const own = cards.find((item) => item.effect === effect);
      if (own) own.status = "executing";
      let last: ConnectorEvent | undefined;
      const readComputerFile = async (path: string) => {
        const text = disk.get(path);
        if (text === undefined) throw new Error("missing");
        return { name: path, mimeType: "application/pdf", content: Buffer.from(text) };
      };
      const connectorCall = { ...call.connectorCall, args: call.args };
      const events = confirmedCall(ctx, call, connectorCall, {
        ...context,
        signal,
        readComputerFile,
      });
      for await (const event of events) last = event;
      if (own) own.status = "completed";
      return last?.type === "error" ? { error: last.message } : (last as { data: unknown }).data;
    },
  };
}
type World = ReturnType<typeof start>;

beforeEach(() => void vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

const GMAIL: Entry = ["GMAIL_SEND_DRAFT", { draft_id: "draft-1" }];
const OUTLOOK: Entry = ["OUTLOOK_SEND_DRAFT", { message_id: "draft-1" }];
const FORWARD: Entry = [
  "OUTLOOK_FORWARD_MESSAGE",
  { message_id: "draft-1", to_recipients: ["eve@example.test"], comment: "See below" },
];
const WITH_FILE: Entry = ["GMAIL_SEND_EMAIL", { ...LETTER, attachment: "report.pdf" }];
const PLAIN: Entry = ["GMAIL_SEND_EMAIL", LETTER];

describe("what the person saw is what leaves", () => {
  it.each([
    ["a Gmail draft", GMAIL, ["Hello Ann", "offer.pdf (23.4 KB)", "Work mail"]],
    ["an Outlook draft", OUTLOOK, ["Hello Ann", "offer.pdf (23.4 KB)", "Office"]],
    ["an Outlook forward", FORWARD, ["Original text: Hello Ann", "eve@example.test", "offer.pdf"]],
    ["an email with a computer file", WITH_FILE, ["Attached files: report.pdf (11 B)"]],
  ])("sends %s once it was shown whole", async (_, entry, lines) => {
    const world = start();
    const card = await world.ask([entry]);
    for (const line of lines) expect(card.detail).toContain(line);
    expect(world.mail.sent).toEqual([]);
    expect(await world.run([entry])).not.toHaveProperty("error");
    expect(world.mail.sent).toEqual([
      expect.objectContaining({
        tool: entry[0],
        account: entry[0].startsWith("GMAIL") ? "ca_gmail" : "ca_outlook",
      }),
    ]);
  });

  const changes: [string, Entry, (world: World) => void][] = [
    ["the text of a Gmail draft", GMAIL, ({ mail }) => mail.change("draft-1", { body: "Bye" })],
    [
      "who receives an Outlook draft",
      OUTLOOK,
      ({ mail }) => mail.change("draft-1", { to: "eve@example.test" }),
    ],
    [
      "a file of a Gmail draft",
      GMAIL,
      ({ mail }) => mail.change("draft-1", { files: [{ name: "offer.pdf", size: 9 }] }),
    ],
    [
      "an inline file of an Outlook draft",
      OUTLOOK,
      ({ mail }) =>
        mail.drafts.get("draft-1")!.files.push({ name: "logo.png", size: 7, inline: true }),
    ],
    [
      "the email an Outlook forward passes on",
      FORWARD,
      ({ mail }) => mail.change("draft-1", { body: "Secret" }),
    ],
    ["the draft, which is gone", GMAIL, ({ mail }) => mail.drafts.delete("draft-1")],
  ];

  describe.each(changes)("when %s changes", (_, entry, change) => {
    it("shows the new one when it changes before the card", async () => {
      const world = start();
      change(world);
      if (!world.mail.drafts.has("draft-1")) {
        await expect(world.ask([entry])).rejects.toThrow("could not be read");
        return;
      }
      await world.ask([entry]);
      expect(await world.run([entry])).not.toHaveProperty("error");
    });

    it("sends nothing when it changes while the card waits", async () => {
      const world = start();
      await world.ask([entry]);
      change(world);
      expect(await world.run([entry])).toEqual({ error: expect.stringMatching(/did not run/) });
      expect(world.mail.sent).toEqual([]);
    });

    it("sends nothing when it changes while the connector prepares", async () => {
      const world = start();
      await world.ask([entry]);
      const { connector, mail } = world;
      const execute = connector.execute.bind(connector);
      vi.spyOn(connector, "execute").mockImplementation((call, context) => {
        // Reading the draft again is not the send. The send first lists the accounts.
        if (!call.executionId.endsWith(":read")) {
          const list = mail.accounts;
          const get = () => {
            Object.defineProperty(mail, "accounts", { value: list });
            change(world);
            return list;
          };
          Object.defineProperty(mail, "accounts", { get, configurable: true });
        }
        return execute(call, context);
      });
      expect(await world.run([entry])).toEqual({ error: expect.stringMatching(/did not run/) });
      expect(world.mail.sent).toEqual([]);
    });

    it("stops there when it changes between two actions of a group", async () => {
      const world = start();
      const group: Entry[] = [PLAIN, entry, PLAIN];
      await world.ask(group);
      world.mail.before.set("GMAIL_SEND_EMAIL", () => change(world));
      const result = await world.run(group);
      expect(world.mail.sent.map(({ tool }) => tool)).toEqual(["GMAIL_SEND_EMAIL"]);
      expect(result).toEqual({
        error: expect.stringMatching(/did not run/),
        results: [
          { action: PLAIN[0], status: "done", data: expect.anything() },
          { action: entry[0], status: "not_started", error: expect.stringMatching(/changed/) },
          {
            action: PLAIN[0],
            status: "not_started",
            error: expect.stringMatching(/an earlier one/),
          },
        ],
      });
    });
  });

  it("sends the very bytes it checked, and none that changed after the card", async () => {
    const world = start();
    await world.ask([WITH_FILE]);
    world.disk.set("report.pdf", "other bytes");
    expect(await world.run([WITH_FILE])).toEqual({ error: expect.stringMatching(/a file/) });
    expect(world.mail.sent).toEqual([]);
    expect(world.mail.uploads).toEqual([]);

    await world.ask([WITH_FILE], "effect-2");
    world.mail.before.set("upload", () => world.disk.set("report.pdf", "late bytes"));
    expect(await world.run([WITH_FILE], "effect-2")).not.toHaveProperty("error");
    expect(world.mail.uploads.at(-1)).toBe("other bytes");
    expect(world.mail.sent).toHaveLength(1);
  });

  it("uploads nothing of a changed file through the route of one account either", async () => {
    const world = start();
    world.disk.set("report.pdf", "other bytes");
    world.connections.push({ ...world.connections[0]!, id: "three", providerRef: "ca_second" });
    const seen: unknown[] = [];
    const events: ConnectorEvent[] = [];
    for await (const event of world.connector.execute(
      {
        tool: WITH_FILE[0],
        args: WITH_FILE[1],
        executionId: "direct",
        route: {
          connectorId: "composio",
          connectionId: "one",
          resourceId: "gmail",
          resourceRevision: "ca_gmail",
          toolName: WITH_FILE[0],
        },
      },
      {
        ...world.context,
        readComputerFile: async (name) => ({
          name,
          mimeType: "application/pdf",
          content: Buffer.from(world.disk.get(name)!),
        }),
        confirmCall: async (...asked) => {
          seen.push(asked);
          throw new Error("It changed");
        },
      },
    ))
      events.push(event);
    expect(events).toEqual([{ type: "error", message: "It changed" }]);
    expect(seen).toEqual([["ca_gmail", "upload"]]);
    expect(world.mail.uploads).toEqual([]);
    expect(world.mail.calls).toEqual([]);
  });

  it("keeps the same local account but not another remote one behind it", async () => {
    for (const entry of [PLAIN, GMAIL]) {
      const world = start();
      await world.ask([entry]);
      world.connections[0]!.providerRef = "ca_other";
      world.mail.accounts[0]!.id = "ca_other";
      expect(await world.run([entry])).toEqual({ error: expect.stringMatching(/account/) });
      expect(world.mail.sent).toEqual([]);
    }
  });

  it("asks nobody about an account it cannot pin to one reference", async () => {
    const world = start();
    world.connections[0]!.providerRef = "gmail";
    await expect(world.ask([PLAIN])).rejects.toThrow("reconnect");
  });

  it("does not run a call whose arguments are not those of the card", async () => {
    const world = start();
    await world.ask([PLAIN]);
    const other: Entry = [PLAIN[0], { ...LETTER, bcc: ["eve@example.test"] }];
    expect(await world.run([other])).toEqual({ error: expect.stringMatching(/did not run/) });
    expect(world.mail.sent).toEqual([]);
  });

  it("sends the text the person edited on the card, and nothing else beside it", async () => {
    const world = start({ editable: true });
    const { outgoingDraft } = await world.ask([PLAIN]);
    outgoingDraft!.values.body = "Edited";
    const edited = { ...LETTER, body: "Edited" };
    for (const other of [LETTER, { ...edited, bcc: ["eve@example.test"] }, { ...edited, x: "1" }])
      expect(await world.run([[PLAIN[0], other]])).toEqual({
        error: expect.stringMatching(/did not run/),
      });
    expect(world.mail.sent).toEqual([]);
    expect(await world.run([[PLAIN[0], edited]])).not.toHaveProperty("error");
    expect(world.mail.sent).toMatchObject([{ args: edited }]);
  });

  it("wants a new card when an older one never showed the account, also for a new email", async () => {
    for (const entry of [PLAIN, GMAIL]) {
      const world = start();
      await world.ask([entry]);
      delete world.cards[0]!.block.secondfireGate;
      expect(await world.run([entry])).toEqual({ error: expect.stringMatching(/older card/) });
      expect(world.mail.calls.filter(({ tool }) => tool.includes("SEND"))).toEqual([]);
    }
  });

  it("changes nothing for other installations", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "");
    const world = start();
    expect(await world.run([GMAIL, OUTLOOK])).not.toHaveProperty("error");
    expect(world.mail.calls.map(({ tool }) => tool)).toEqual([GMAIL[0], OUTLOOK[0]]);
  });
});

describe("a group whose first action does not succeed for sure", () => {
  const group = [PLAIN, GMAIL, PLAIN];
  const own = (response: object, rest: object = {}) => ({
    data: { results: [{ tool_slug: PLAIN[0], response, ...rest }] },
    error: null,
    resultType: "completed",
  });
  it.each<[string, "refused" | "uncertain", (answer: Record<string, unknown>) => unknown]>([
    [
      "a failure without a word",
      "refused",
      () => own({ successful: false, data: { status_code: 404 } }),
    ],
    ["a failure with one", "refused", () => own({ successful: false, error: "No such address" })],
    [
      "a failure of the whole call",
      "refused",
      () => ({ ...own({ successful: false }), error: "1 out of 1 tools failed" }),
    ],
    [
      "a failure on the service's side",
      "uncertain",
      () => own({ successful: false, data: { status_code: 502 } }),
    ],
    ["an answer without an outcome", "uncertain", () => own({ data: {} })],
    [
      "an unknown form",
      "uncertain",
      () => ({ data: { ok: 1 }, error: null, resultType: "completed" }),
    ],
    [
      "two outcomes that disagree",
      "uncertain",
      () => ({ ...own({ successful: true }), error: "Failed" }),
    ],
    [
      "a lost answer",
      "uncertain",
      () => {
        throw new Error("socket closed");
      },
    ],
  ])("stops after %s", async (_, status, reply) => {
    const world = start();
    await world.ask(group);
    world.mail.replies.set(PLAIN[0], reply);
    const result = await world.run(group);
    expect(world.mail.sent.map(({ tool }) => tool)).toEqual([PLAIN[0]]);
    expect(result).toMatchObject({
      error: expect.any(String),
      results: [{ status }, { status: "not_started" }, { status: "not_started" }],
    });
    expect((result as { uncertain?: true }).uncertain).toBe(
      status === "uncertain" ? true : undefined,
    );
  });

  it("says that an action never left when its file could not be uploaded", async () => {
    const world = start();
    await world.ask([WITH_FILE, PLAIN]);
    world.mail.before.set("upload", () => {
      throw new Error("Storage is full");
    });
    expect(await world.run([WITH_FILE, PLAIN])).toMatchObject({
      error: expect.stringContaining("Storage is full"),
      results: [{ status: "not_started" }, { status: "not_started" }],
    });
    expect(world.mail.sent).toEqual([]);
  });

  it("remembers what was done when the run is cut short", async () => {
    const world = start();
    await world.ask(group);
    const cut = new AbortController();
    world.mail.before.set("GMAIL_SEND_DRAFT", () => {
      cut.abort(new Error("stopped"));
      throw cut.signal.reason;
    });
    await expect(world.run(group, "effect-1", cut.signal)).rejects.toThrow("stopped");
    const settled = await settleGroup(world.prisma, "effect-1");
    expect(settled).toMatchObject({
      uncertain: true,
      results: [
        { action: PLAIN[0], status: "done" },
        { action: GMAIL[0], status: "uncertain" },
        { action: PLAIN[0], status: "not_started" },
      ],
    });
    expect(world.cards[0]!.status).toBe("uncertain");
  });

  it("sends nothing more once the effect is no longer its own", async () => {
    const world = start();
    await world.ask(group);
    world.mail.before.set(PLAIN[0], () => {
      world.cards[0]!.status = "uncertain";
    });
    await expect(world.run(group)).rejects.toThrow("uncertain outcome");
    expect(world.mail.sent).toHaveLength(1);
  });
});

describe("a draft on a card that waits", () => {
  const edit: Entry = ["GMAIL_UPDATE_DRAFT", { draft_id: "draft-1", body: "Bye" }];
  const byMessage: Entry = [
    "GMAIL_BATCH_MODIFY_MESSAGES",
    { messageIds: ["draft-1-message-1"], addLabelIds: ["STARRED"] },
  ];

  it("cannot be changed by another action, with a card or without", async () => {
    const world = start();
    await world.ask([GMAIL]);
    await expect(world.ask([edit], "effect-2")).rejects.toThrow("waits for the person's answer");
    expect(await world.run([byMessage], "effect-3")).toEqual({
      error: expect.stringMatching(/waits for the person's answer/),
    });
    expect(world.mail.calls.map(({ tool }) => tool)).toEqual(["GMAIL_GET_DRAFT"]);
  });

  it("does not hold a draft of another mailbox that has the same code", async () => {
    const world = start();
    await world.ask([GMAIL]);
    const other: Entry = ["OUTLOOK_UPDATE_EMAIL", { message_id: "draft-1", is_read: false }];
    await expect(world.ask([other], "effect-2")).resolves.toBeDefined();
    // A card that never said its mailbox still holds the code everywhere.
    delete world.cards[0]!.block.secondfireGate!.holds![0]!.account;
    await expect(world.ask([other], "effect-3")).rejects.toThrow("waits for the person's answer");
  });

  it("can be read, and is free once the card ended", async () => {
    const world = start();
    await world.ask([GMAIL]);
    const read: Entry = ["GMAIL_GET_DRAFT", { draft_id: "draft-1" }];
    expect(await world.run([read], "effect-2")).not.toHaveProperty("error");
    world.cards[0]!.status = "denied";
    await expect(world.ask([edit], "effect-3")).resolves.toBeDefined();
  });
});

describe("the attachments of an email", () => {
  it("lists the inline ones Outlook does not count", async () => {
    const world = start();
    world.mail.change("draft-1", { files: [{ name: "logo.png", size: 2_048, inline: true }] });
    expect((await world.ask([OUTLOOK])).detail).toContain("Email attachments: logo.png (2 KB)");
  });

  it.each<[string, Entry, (world: World) => void, RegExp]>([
    [
      "a draft for nobody",
      GMAIL,
      ({ mail }) => mail.change("draft-1", { to: "" }),
      /has no recipient/,
    ],
    [
      "a file without a size",
      GMAIL,
      ({ mail }) => mail.change("draft-1", { files: [{ name: "a.pdf", size: Number.NaN }] }),
      /all its attachments/,
    ],
  ])("refuses %s", async (_, entry, act, reason) => {
    const world = start();
    act(world);
    await expect(world.ask([entry])).rejects.toThrow(reason);
  });

  it.each([
    ["a file that is not there", { attachment: "gone.pdf" }],
    ["a storage code", { attachment: { name: "a.pdf", mimetype: "a/b", s3key: "uploads/1" } }],
    ["a link", { attachments: ["https://files.example.test/a.pdf"] }],
  ])("refuses %s", async (_, own) => {
    const world = start();
    await expect(world.ask([["GMAIL_SEND_EMAIL", { ...LETTER, ...own }]])).rejects.toThrow(
      "name and size of every file",
    );
  });

  it("refuses a list Outlook does not give whole", async () => {
    const world = start();
    world.mail.change("draft-1", {
      files: Array.from({ length: 100 }, (_, index) => ({ name: `${index}.pdf`, size: 1 })),
    });
    await expect(world.ask([OUTLOOK])).rejects.toThrow("all its attachments");
  });
});

describe("replying and forwarding", () => {
  it.each<[string, Entry, (id: string) => Entry]>([
    [
      "GMAIL_REPLY_TO_THREAD",
      [
        "GMAIL_CREATE_EMAIL_DRAFT",
        { thread_id: "conversation-1", recipient_email: "ann@example.test", body: "Thanks" },
      ],
      (draft_id) => ["GMAIL_SEND_DRAFT", { draft_id }],
    ],
    [
      "OUTLOOK_REPLY_EMAIL",
      ["OUTLOOK_CREATE_DRAFT_REPLY", { message_id: "draft-1", comment: "Thanks" }],
      (message_id) => ["OUTLOOK_SEND_DRAFT", { message_id }],
    ],
    [
      "OUTLOOK_FORWARD_MESSAGE",
      [
        "OUTLOOK_CREATE_FORWARD_DRAFT",
        { message_id: "draft-1", mail_folder_id: "inbox", to_recipients: ["eve@example.test"] },
      ],
      (message_id) => ["OUTLOOK_SEND_DRAFT", { message_id }],
    ],
  ])("points %s to a draft in the conversation, then sends it", async (direct, create, send) => {
    const world = start();
    const args = { message_id: "gone", thread_id: "conversation-1", comment: "Thanks" };
    const refused = await world.ask([[direct, args]]).catch((error: Error) => error.message);
    expect(refused).toContain(create[0]);
    expect(refused).toContain(send("")[0]);
    // The draft itself needs no yes: it is one of the small changes.
    await world.run([create], "effect-draft");
    const [id, draft] = [...world.mail.drafts].at(-1)!;
    const entry = send(id);
    const card = await world.ask([entry]);
    expect(card.detail).toMatch(/Email to: \w+@example.test/);
    expect(await world.run([entry])).not.toHaveProperty("error");
    expect(draft.thread).toBe("conversation-1");
    expect(world.mail.sent.at(-1)!.args).toEqual(entry[1]);
  });

  it("names only operations the public catalog has", () => {
    const named = Object.values(UNSHOWABLE).flatMap((text) => text.match(/[A-Z]+(?:_[A-Z]+)+/g));
    for (const slug of named.flatMap((name) => name ?? []))
      expect(COMPOSIO_MAIL).toHaveProperty(slug);
  });

  it.each([
    ["a campaign", "MAILCHIMP_SEND_CAMPAIGN", { campaign_id: "c-1" }, "finish the send in the app"],
    ["an invoice", "STRIPE_SEND_INVOICE", { invoice: "in_1" }, "finish the send in the app"],
    ["a reply of another app", "ZOHO_MAIL_REPLY_EMAIL", { message_id: "1" }, "reply in the app"],
    [
      "a template",
      "GMAIL_SEND_EMAIL",
      { to: "ann@example.test", template_id: "t-1" },
      "as a new email with its recipients",
    ],
  ])("says what to do with %s", async (_, action, args, way) => {
    await expect(start().ask([[action, args]])).rejects.toThrow(way);
  });
});
