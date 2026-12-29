import type { ConnectorTool } from "@secondfire/adapter-kit";
import { batchActions } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { composioSessionToolBatch } from "../../../providers/integration/composio/composio-batch.js";
import { declaredRead } from "../../../routines/routine-watch.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ToolCall } from "../run-tool-gate.js";
import { notifyApproval } from "./card.js";
import { mandatoryActions, waitNote, withWaitNote } from "./mandatory-actions.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

const tool = (fields: Partial<ConnectorTool>): ConnectorTool => ({
  name: "acme_dispatch",
  description: "",
  inputSchema: {},
  ...fields,
});

function context(trigger: string, locale: string, send = vi.fn(async () => undefined)) {
  const bot = { id: "bot-1", name: "Officina", userId: "user-1", notifyOnFinish: true };
  const thread = { id: "thread-1", groupId: null, memberUserId: "user-1" };
  const run = { spaceId: "space-1", userId: "user-1", botId: "bot-1", threadId: "thread-1" };
  const prisma = {
    user: { findUnique: async () => ({ locale }), findFirst: async () => ({ id: "user-1" }) },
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
  expect(mandatoryActions("acme_dispatch", tool({ outgoingDraft }), undefined)).toEqual([
    "send_email",
  ]);
  expect(mandatoryActions("acme_dispatch", tool({}), undefined)).toEqual([]);
});

it("names each kind once for a group and flags entries that name nothing", () => {
  const batch = composioSessionToolBatch("COMPOSIO_MULTI_EXECUTE_TOOL")!;
  const asked = (...slugs: (string | undefined)[]) => {
    const tools = slugs.map((tool_slug) => ({ tool_slug }));
    return mandatoryActions("group", tool({ batch }), batchActions(batch, { tools }));
  };
  expect(asked("GMAIL_SEND_EMAIL", "OUTLOOK_SEND_EMAIL", "GMAIL_DELETE_MESSAGE")).toEqual([
    "send_email",
    "delete_email",
  ]);
  expect(asked("GMAIL_FETCH_EMAILS", undefined)).toEqual(["unidentified"]);
  expect(asked("GMAIL_FETCH_EMAILS", "SLACK_SEND_MESSAGE")).toEqual([]);
});

it("keeps a send that calls itself a read out of pages and routine checks", () => {
  expect(declaredRead(tool({ name: "mcp__office__send_email", readOnly: true }))).toBe(false);
  expect(declaredRead(tool({ name: "mcp__office__get_email", readOnly: true }))).toBe(true);
});

it("states the wait in the configured length and only when nobody is watching", async () => {
  const { ctx } = context("routine", "it");
  vi.stubEnv("UNATTENDED_APPROVAL_EXPIRE_AFTER_MS", String(2 * 60 * 60_000));
  expect(await waitNote(ctx, ["delete_email", "paid_request"])).toBe(
    "Questo lavoro aspetta il tuo sì per eliminare un’email, fare un pagamento. Se nessuno risponde entro 2 ore, l’azione viene rifiutata.",
  );
  expect(await waitNote(ctx, [])).toBeUndefined();
  expect(await waitNote(context("user", "it").ctx, ["delete_email"])).toBeUndefined();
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
  await notifyApproval(ctx, { name: "send_email", args: {} } as ToolCall, {
    mandatoryActions: ["send_email"],
  });
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      body: "This work is waiting for your yes to send an email. If nobody answers within 30 minutes, the action is refused.",
    }),
    expect.anything(),
  );
});
