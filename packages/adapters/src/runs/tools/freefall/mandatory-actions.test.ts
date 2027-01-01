import type { ConnectorTool } from "@secondfire/adapter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UNAVAILABLE_TOOL } from "../../../mcp/mcp-connector.tool-definition.js";
import { composioSessionToolBatch } from "../../../providers/integration/composio/composio-batch.js";
import { declaredRead } from "../../../routines/routine-watch.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ToolCall } from "../run-tool-gate.js";
import { cardDeadline, notifyApproval } from "./card.js";
import { mandatoryActions, waitNote, withWaitNote } from "./mandatory-actions.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

const tool = (fields: Partial<ConnectorTool>): ConnectorTool => ({
  name: "acme_dispatch",
  description: "",
  inputSchema: {},
  ...fields,
});

function context(
  trigger: string,
  locale: string,
  timezone: string | null = null,
  send = vi.fn(async () => undefined),
) {
  const bot = { id: "bot-1", name: "Officina", userId: "user-1", notifyOnFinish: true };
  const thread = { id: "thread-1", groupId: null, memberUserId: "user-1" };
  const run = { spaceId: "space-1", userId: "user-1", botId: "bot-1", threadId: "thread-1" };
  const prisma = {
    user: {
      findUnique: async () => ({ locale, timezone }),
      findFirst: async () => ({ id: "user-1" }),
    },
    bot: { findFirst: async () => ({ ...bot, thread }), findUnique: async () => bot },
    run: { findFirst: async () => ({ bot, thread }) },
    thread: {
      findFirst: async () => ({ ...thread, bot }),
      findUnique: async () => ({ ...thread, bot }),
      findMany: async () => [],
    },
    routine: { findFirst: async () => null },
    spaceMember: { findMany: async () => [{ userId: "user-1" }] },
  };
  const ctx = {
    deps: { prisma, events: {}, notifications: { send } },
    run: { ...run, trigger },
    bot,
    thread,
    secrets: [],
  } as unknown as RunContext;
  return { ctx, send };
}

it("trusts the server's own description of an outgoing email over the tool's name", () => {
  const outgoingDraft = {
    kind: "email",
    source: "Mail",
    keys: { to: "to", subject: "subject", body: "body" },
  } as const;
  expect(mandatoryActions("acme_dispatch", tool({ outgoingDraft }), {})).toEqual(["send_email"]);
  expect(mandatoryActions("acme_dispatch", tool({}), {})).toEqual([]);
});

it("reads an operation from any of the names its tool carries", () => {
  const route = { connectorId: "mcp", resourceId: "server-1", toolName: "get_message" };
  const listed = tool({ name: "mcp__my_gmail__get_message_7", route });
  expect(mandatoryActions(listed.name, listed, {})).toEqual([]);
  const send = tool({ name: "mcp__my_gmail__x", route: { ...route, toolName: "send_message" } });
  expect(mandatoryActions(send.name, send, {})).toEqual(["send_email"]);
});

it("names each kind once for a group and flags entries that name nothing", () => {
  const batch = composioSessionToolBatch("COMPOSIO_MULTI_EXECUTE_TOOL")!;
  const asked = (...slugs: (string | undefined)[]) => {
    const tools = slugs.map((tool_slug) => ({ tool_slug }));
    return mandatoryActions("group", tool({ batch }), { tools });
  };
  expect(asked("GMAIL_SEND_EMAIL", "OUTLOOK_SEND_EMAIL", "GMAIL_DELETE_MESSAGE")).toEqual([
    "send_email",
    "delete_email",
  ]);
  expect(asked("GMAIL_FETCH_EMAILS", undefined)).toEqual(["unidentified"]);
  expect(asked("GMAIL_FETCH_EMAILS", "SLACK_SEND_MESSAGE")).toEqual([]);
});

it("takes a small change in a group only when nothing beside it can change it", () => {
  const batch = composioSessionToolBatch("COMPOSIO_MULTI_EXECUTE_TOOL")!;
  const draft = { tool_slug: "GMAIL_CREATE_EMAIL_DRAFT", arguments: { subject: "Hi" } };
  const asked = (args: Record<string, unknown>) => mandatoryActions("group", tool({ batch }), args);
  expect(asked({ tools: [draft], thought: "…", session_id: "s-1" })).toEqual([]);
  expect(asked({ tools: [{ ...draft, account: "ca_1" }] })).toEqual([]);
  expect(asked({ tools: [{ ...draft, custom_auth: {} }] })).toEqual(["unlisted"]);
  expect(asked({ tools: [draft], account: "instant_account" })).toEqual(["unlisted"]);
});

it("asks nothing for the stand-in of a server that did not answer", () => {
  const route = { connectorId: "mcp", resourceId: "server-1", toolName: UNAVAILABLE_TOOL };
  const standIn = tool({ name: "mcp__gmail__unavailable", route });
  expect(mandatoryActions(standIn.name, standIn, {})).toEqual([]);
});

it("keeps a send that calls itself a read out of pages and routine checks", () => {
  expect(declaredRead(tool({ name: "mcp__office__send_email", readOnly: true }))).toBe(false);
  expect(declaredRead(tool({ name: "mcp__office__get_email", readOnly: true }))).toBe(true);
  // For a known app only a listed read passes, whatever the connector says.
  expect(declaredRead(tool({ name: "mcp__stripe__fetch_node", readOnly: true }))).toBe(false);
  expect(declaredRead(tool({ name: "mcp__stripe__list_invoices", readOnly: true }))).toBe(true);
});

const NINE = Date.UTC(2030, 0, 15, 20, 45);

it("states the deadline on the person's own clock and only when the card has one", async () => {
  const rome = context("routine", "it", "Europe/Rome").ctx;
  expect(await waitNote(rome, ["delete_email", "paid_request"], NINE)).toBe(
    "Questo lavoro aspetta il tuo sì per eliminare un’email, fare un pagamento. Scadenza: 15 gennaio alle ore 21:45. Dopo, l’azione viene rifiutata.",
  );
  for (const zone of [null, "Not/AZone"])
    expect(await waitNote(context("routine", "it", zone).ctx, ["send_email"], NINE)).toContain(
      "20:45 UTC",
    );
  expect(await waitNote(rome, ["reply_business_chat"], NINE)).toContain(
    "rispondere a un contatto esterno",
  );
  expect(await waitNote(rome, [], NINE)).toBeUndefined();
  expect(await waitNote(rome, ["delete_email"], undefined)).toBeUndefined();
});

it("gives an unattended card one deadline, on a whole minute", () => {
  vi.stubEnv("UNATTENDED_APPROVAL_EXPIRE_AFTER_MS", String(2 * 60 * 60_000));
  const before = Date.now();
  const ends = cardDeadline(context("routine", "it").ctx, {})!;
  expect(ends % 60_000).toBe(0);
  expect(ends - before).toBeGreaterThanOrEqual(2 * 60 * 60_000);
  expect(ends - before).toBeLessThan(2 * 60 * 60_000 + 61_000);
  expect(cardDeadline(context("user", "it").ctx, {})).toBeUndefined();
  vi.stubEnv("SECONDFIRE_PILOT", "");
  expect(cardDeadline(context("routine", "it").ctx, {})).toBeUndefined();
});

it("keeps the note apart from the email it is about", () => {
  const card = withWaitNote("Note", {
    kind: "ask",
    text: "Send email to one@example.test?",
    detail: "Subject\n\nBody",
    emailEnvelope: { to: ["one@example.test"], cc: [] },
  });
  expect(card).toMatchObject({ detail: "Note\n\nSubject\n\nBody" });
  expect(card).not.toHaveProperty("emailEnvelope");
});

it("puts the same words in the notification", async () => {
  vi.stubEnv("SECONDFIRE_PILOT", "");
  const { ctx, send } = context("routine", "en");
  const card = { mandatoryActions: ["send_email"] };
  await notifyApproval(ctx, { name: "send_email", args: {} } as ToolCall, card, "message-1", NINE);
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      body: expect.stringMatching(/yes to send an email\. Deadline: January 15 at 8:45\sPM UTC\./),
    }),
    expect.anything(),
  );
});
