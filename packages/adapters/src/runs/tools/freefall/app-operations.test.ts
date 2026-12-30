import { COMMON_OPERATIONS, KNOWN_APPS } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { APP_CHANGES } from "./app-changes.js";
import { appAction } from "./app-operations.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

const KINDS = ["send_email", "delete_email", "paid_request"] as const;
const apps = Object.keys(KNOWN_APPS);
const camel = (name: string) =>
  name.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** The same operation as the connectors, servers and gateways can spell it. */
function spellings(app: string, name: string): [string, string | undefined][] {
  const alias = KNOWN_APPS[app]!.aliases[0]!;
  return [
    [name, app],
    [`${alias}_${name}`.toUpperCase(), undefined],
    [`${alias}-${name.replaceAll("_", "-")}`, alias],
    [camel(name), alias],
    [`mcp__${alias}__${name}`, undefined],
    [`tools.${alias}.${name.split("_").join(".")}`, undefined],
    [`app-tool/["connector","${alias}","${name}"]`, undefined],
  ];
}

it.each(apps)("says what each send, delete or payment of %s does in every spelling", (app) => {
  for (const kind of KINDS)
    for (const name of [...COMMON_OPERATIONS[kind], ...(KNOWN_APPS[app]![kind] ?? [])])
      for (const [spelled, from] of spellings(app, name))
        expect(appAction(spelled, from, {}), spelled).toBe(kind);
});

// Written by hand: nothing here comes from the lists under test.
const INVENTED = [
  "enroll_everyone",
  "synchronize_ledger",
  "tag_lists",
  "label_everyone",
  "archive_messages",
  "get_widget",
  "get_message_and_archive",
  "list_messages_quietly",
  "read_and_forget_messages",
  "search_messages_then_move",
  "messages_list_purge_later",
  "fetch_node",
  "run_query",
  "graph_ql_query",
  "graph_ql_mutation",
  "bulk_query_operation",
  "make_api_request",
  "api_write",
  "create_draft_and_schedule",
  "add_label_to_everyone",
  "update_entries",
  "updates_entry",
  "create_queries",
];

it.each(apps)("asks for everything it was not told about in %s", (app) => {
  for (const name of INVENTED)
    for (const [spelled, from] of spellings(app, name))
      for (const args of [undefined, {}, { id: "1" }, '{"id":"1"}'])
        expect(appAction(spelled, from, args), spelled).toBeDefined();
});

it.each([
  // A payment source, whatever the operation that carries it.
  ["STRIPE_CREATE_CUSTOMER_SOURCE", { customer: "cus_1", source: "tok_1" }],
  ["STRIPE_UPDATE_CUSTOMER", { customer: "cus_1", source: "tok_1" }],
  ["STRIPE_ATTACH_PAYMENT_METHOD", { customer: "cus_1" }],
  ["PAYPAL_CREATE_INVOICE", { detail: {} }],
  ["SQUARE_UPDATE_ORDER", { order_id: "1" }],
  // The bot writes the document, so its name proves nothing.
  ["SHOPIFY_GRAPH_QL_QUERY", { query: "mutation { orderCancel }" }],
  ["SHOPIFY_RUN_BULK_OPERATION_QUERY", { query: "{ orders }" }],
  // Folders by code, by name and as JMAP writes them.
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { operation: "move", destination_folder_id: 7 }],
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { operation: "mark_read", destination_folder_id: 7 }],
  ["ZOHO_MAIL_MESSAGES_UPDATE_MESSAGES", { mode: 4, message_ids: ["1"] }],
  ["OUTLOOK_MOVE_MESSAGE", { message_id: "m-1", destination_id: "AAMkAGI2" }],
  ["OUTLOOK_MOVE_MESSAGE", { message_id: "m-1", destination_id: { id: "archive" } }],
  // It can send a receipt to who wrote the email.
  ["OUTLOOK_UPDATE_EMAIL", { message_id: "m-1", is_read: true }],
  // A field whose effect no page explains.
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { operation: "mark_read", is_archive: true }],
  ["mcp__fastmail__update_email", { update: { "m-1": { mailboxIds: { "mb-9": true } } } }],
  ["mcp__fastmail__update_email", { update: { "m-1": { "mailboxIds/mb-9": true } } }],
  // Who may write in the person's name, and who receives from now on.
  ["GMAIL_SETTINGS_SEND_AS_CREATE", { sendAsEmail: "ann@example.test" }],
  ["KLAVIYO_CREATE_CLIENT_SUBSCRIPTION", { email: "ann@example.test" }],
  ["postmark-create-signature", { fromEmail: "ann@example.test" }],
])("asks for %s with %j", (name, args) => {
  expect(appAction(name, undefined, args)).toBeDefined();
});

it.each([
  ["GMAIL_FETCH_EMAILS", { query: "invoice" }],
  ["GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", { message_id: "m-1" }],
  ["tools.gmail.work.users.messages.list", { q: "invoice" }],
  ["mcp__gmail__search_threads", { query: "invoice" }],
  ["microsoft_outlook-find-email", { search: "invoice" }],
  ["OUTLOOK_LIST_MESSAGES", { top: 5 }],
  ["ZOHO_MAIL_MESSAGES_LIST_EMAILS", {}],
  ["SHOPIFY_LIST_ORDERS", {}],
  ["SHOPIFY_GET_ORDERS_WITH_FILTERS", { status: "open" }],
  ["STRIPE_LIST_INVOICES", { limit: 3 }],
  ["tools.stripe.payment_intents.list", {}],
  ["PAYPAL_LIST_INVOICES", {}],
  ["SQUARE_RETRIEVE_ORDER", { order_id: "1" }],
  ["GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "ann@example.test", subject: "Hi", body: "…" }],
  ["mcp__gmail__create_draft", { to: ["ann@example.test"], subject: "Hi", htmlBody: "<p>…</p>" }],
  ["OUTLOOK_CREATE_DRAFT_REPLY", { message_id: "m-1", comment: "Thanks" }],
  ["ZOHO_MAIL_MESSAGES_CREATE_DRAFT", { accountId: "1", toAddress: "ann@example.test" }],
  ["GMAIL_ADD_LABEL_TO_EMAIL", { message_id: "m-1", add_label_ids: ["STARRED", "Label_7"] }],
  ["GMAIL_BATCH_MODIFY_MESSAGES", { messageIds: ["1", "2"], removeLabelIds: ["UNREAD"] }],
  ["OUTLOOK_UPDATE_EMAIL", { message_id: "m-1", is_read: false, categories: ["Clients"] }],
  ["OUTLOOK_MOVE_MESSAGE", { message_id: "m-1", destination_id: "archive" }],
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { account_id: "1", operation: "mark_read" }],
])("does not ask for the everyday %s", (name, args) => {
  expect(appAction(name, undefined, args)).toBeUndefined();
  expect(appAction(name, undefined, JSON.stringify(args))).toBeUndefined();
});

it("asks again when a small change carries anything else", () => {
  const draft = { recipient_email: "ann@example.test", subject: "Hi" };
  expect(appAction("GMAIL_CREATE_EMAIL_DRAFT", undefined, draft)).toBeUndefined();
  for (const extra of [
    { send_at: "tomorrow" },
    { user_id: "boss@example.test" },
    { subject: { text: "Hi" } },
    { is_html: "yes" },
    { cc: [1] },
    { attachment: { name: "a", run: "b" } },
  ])
    expect(appAction("GMAIL_CREATE_EMAIL_DRAFT", undefined, { ...draft, ...extra })).toBe(
      "unlisted",
    );
  expect(appAction("GMAIL_CREATE_EMAIL_DRAFT", undefined, undefined)).toBe("unlisted");
});

it("says that a label or a folder that empties itself deletes", () => {
  const label = (add_label_ids: unknown) =>
    appAction("GMAIL_ADD_LABEL_TO_EMAIL", undefined, { message_id: "m-1", add_label_ids });
  expect(label(["TRASH"])).toBe("delete_email");
  expect(label(["Trash"])).toBe("delete_email");
  expect(label(["Clients"])).toBe("unlisted");
  const args = { message_id: "m-1", destination_id: "deleteditems" };
  expect(appAction("OUTLOOK_MOVE_MESSAGE", undefined, args)).toBe("delete_email");
});

it("lists no small change for the apps that move money and a reference for each other", () => {
  for (const { app, names, reference } of APP_CHANGES) {
    expect(["stripe", "paypal", "square", "shopify"], names).not.toContain(app);
    expect(URL.parse(reference)?.protocol, names).toBe("https:");
  }
});

it("still says what an unlisted operation does when its name does", () => {
  expect(appAction("SENDGRID_SEND_EMAIL_TO_LIST", undefined)).toBe("send_email");
});

it("leaves other installations alone", () => {
  vi.stubEnv("SECONDFIRE_PILOT", "");
  for (const name of ["GMAIL_SEND_EMAIL", "GMAIL_CREATE_FILTER", "OUTLOOK_MOVE_MESSAGE"])
    expect(appAction(name, undefined, {})).toBeUndefined();
});
