import { COMMON_OPERATIONS, KNOWN_APPS, operationKey } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appAction, SAFE_OPERATIONS } from "./app-operations.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

const KINDS = ["send_email", "delete_email", "paid_request"] as const;
const apps = Object.keys(KNOWN_APPS);
const camel = (name: string) =>
  name.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** The same operation as the connectors, servers and gateways can spell it. */
function spellings(app: string, name: string): [string, string | undefined][] {
  const alias = KNOWN_APPS[app]!.aliases[0]!;
  // The app's own name keeps its order, as in "send_grid".
  const reversed = name
    .replace(/pay_pal|send_grid/, (own) => own.replace("_", ""))
    .split("_")
    .reverse()
    .join("_");
  return [
    [name, app],
    [`${alias}_${name}`.toUpperCase(), undefined],
    [`${alias}-${name.replaceAll("_", "-")}`, alias],
    [camel(name), alias],
    [reversed, app],
    [`mcp__${alias}__${name}`, undefined],
    [`tools.${alias}.${name.split("_").join(".")}`, undefined],
    [`app-tool/["connector","${alias}","${name}"]`, undefined],
  ];
}

it.each(apps)("gives every listed operation of %s one answer however it is spelled", (app) => {
  // A connector that calls it a read changes nothing.
  for (const kind of KINDS)
    for (const name of [...COMMON_OPERATIONS[kind], ...(KNOWN_APPS[app]![kind] ?? [])])
      for (const [spelled, from] of spellings(app, name))
        expect(appAction(spelled, from, { args: {}, readOnly: true }), spelled).toBe(kind);
  const { reads, changes = [] } = SAFE_OPERATIONS[app]!;
  for (const name of [...reads, ...changes])
    for (const [spelled, from] of spellings(app, name))
      expect(appAction(spelled, from, { args: {} }), spelled).toBeUndefined();
});

it.each(apps)("lists no operation of %s twice", (app) => {
  const known = KNOWN_APPS[app]!;
  const { reads, changes = [] } = SAFE_OPERATIONS[app]!;
  const lists = {
    common: KINDS.flatMap((kind) => COMMON_OPERATIONS[kind]),
    mandatory: KINDS.flatMap((kind) => known[kind] ?? []),
    moves: known.moves ?? [],
    reads,
    changes,
  };
  const seen = new Map<string, string>();
  for (const [list, names] of Object.entries(lists))
    for (const name of names) {
      const key = operationKey(name, app);
      expect(seen.get(key), `${name} in ${list}`).toBeUndefined();
      seen.set(key, `${name} in ${list}`);
    }
});

it.each([
  ["GMAIL_CREATE_FILTER", undefined],
  ["stripe_api_write", "stripe"],
  ["SHOPIFY_GRAPH_QL_MUTATION", undefined],
  ["KLAVIYO_ENROLL_EVERYONE", undefined],
])("asks for %s, which no list names", (name, app) => {
  expect(appAction(name, app, {})).toBe("unlisted");
  expect(appAction(name, app, { readOnly: true })).toBeUndefined();
});

it("still says what an unlisted operation does when its name does", () => {
  expect(appAction("SENDGRID_SEND_EMAIL_TO_LIST", undefined, {})).toBe("send_email");
});

it.each([
  ["GMAIL_ADD_LABEL_TO_EMAIL", { add_label_ids: ["TRASH"] }, "delete_email"],
  ["GMAIL_BATCH_MODIFY_MESSAGES", { addLabelIds: ["SPAM"] }, "delete_email"],
  ["gmail.users.messages.modify", '{"addLabelIds":["TRASH"]}', "delete_email"],
  ["GMAIL_ADD_LABEL_TO_EMAIL", { add_label_ids: ["STARRED"] }, undefined],
  ["GMAIL_ADD_LABEL_TO_EMAIL", { remove_label_ids: ["TRASH"] }, undefined],
  ["OUTLOOK_MOVE_MESSAGE", { destination_id: "deleteditems" }, "delete_email"],
  ["OUTLOOK_MOVE_MESSAGE", { destination_id: "AAMkAGI2" }, "delete_email"],
  ["OUTLOOK_MOVE_MESSAGE", { message_id: "m-1" }, "delete_email"],
  ["OUTLOOK_MOVE_MESSAGE", { destination_id: "archive" }, undefined],
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { mode: "markAsRead" }, undefined],
  ["ZOHO_MAIL_MESSAGES_UPDATE_EMAILS", { mode: "moveMessage", destfolderId: "9" }, "delete_email"],
])("reads from the arguments whether %s with %j deletes", (name, args, action) => {
  expect(appAction(name, undefined, { args })).toBe(action);
});

it("sees that a harmless change is told to write to people", () => {
  const call = (notify_customer: boolean) => ({ args: { order: { notify_customer } } });
  expect(appAction("SHOPIFY_UPDATE_CUSTOMER", undefined, call(true))).toBe("send_email");
  expect(appAction("SHOPIFY_UPDATE_CUSTOMER", undefined, call(false))).toBeUndefined();
});

it("leaves other installations alone", () => {
  vi.stubEnv("SECONDFIRE_PILOT", "");
  for (const name of ["GMAIL_SEND_EMAIL", "GMAIL_CREATE_FILTER", "OUTLOOK_MOVE_MESSAGE"])
    expect(appAction(name, undefined, {})).toBeUndefined();
});
