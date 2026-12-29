import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toolAllowsStandingApproval } from "../runs/action-approval.js";
import { mandatoryAppAction, mcpCatalogApp } from "./secondfire-mandatory-actions.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

it.each([
  ["GMAIL_SEND_EMAIL", undefined, "send_email"],
  ["GMAIL_SEND_DRAFT", undefined, "send_email"],
  ["GMAIL_REPLY_TO_THREAD", undefined, "send_email"],
  ["GMAIL_FORWARD_MESSAGE", undefined, "send_email"],
  ["OUTLOOK_REPLY_EMAIL", undefined, "send_email"],
  ["gmail-send-email", "gmail", "send_email"],
  ["microsoft_outlook-send-email", "microsoft_outlook", "send_email"],
  ["sendgrid-send-email-to-list", undefined, "send_email"],
  ["send_message", "gmail", "send_email"],
  ["send_campaign", "mailchimp", "send_email"],
  ["mcp__office__sendEmail", undefined, "send_email"],
  ["tools.gmail.users.messages.send", undefined, "send_email"],
  ["GMAIL_FIND_AND_SEND_DRAFT", undefined, "send_email"],
  ['app-tool/["pipedream","gmail","gmail-send-email"]', undefined, "send_email"],
  ["GMAIL_DELETE_MESSAGE", undefined, "delete_email"],
  ["GMAIL_BATCH_DELETE_MESSAGES", undefined, "delete_email"],
  ["GMAIL_MOVE_TO_TRASH", undefined, "delete_email"],
  ["tools.gmail.users.threads.trash", undefined, "delete_email"],
  ["mcp__office__delete_email", undefined, "delete_email"],
  ["STRIPE_CREATE_REFUND", undefined, "paid_request"],
  ["STRIPE_CONFIRM_PAYMENT_INTENT", undefined, "paid_request"],
  ["STRIPE_GET_OR_CREATE_PAYMENT_INTENT", undefined, "paid_request"],
  ["create_refund", "stripe", "paid_request"],
  ["pay_order", "paypal", "paid_request"],
  ["tools.stripe.payment_intents.create", undefined, "paid_request"],
  ["mcp__domains__buy_domain", undefined, "paid_request"],
])("recognizes %s in %s as %s", (name, app, action) => {
  expect(mandatoryAppAction(name, app)).toBe(action);
});

it.each([
  ["GMAIL_FETCH_EMAILS"],
  ["GMAIL_FETCH_MESSAGE_BY_THREAD_ID"],
  ["GMAIL_LIST_SEND_AS"],
  ["GMAIL_CREATE_EMAIL_DRAFT"],
  ["OUTLOOK_CREATE_DRAFT_REPLY"],
  ["GMAIL_DELETE_DRAFT"],
  ["GMAIL_DELETE_LABEL"],
  ["GMAIL_UNTRASH_MESSAGE"],
  ["tools.gmail.users.messages.list"],
  ["tools.gmail.settings.sendAs.create"],
  ["delete_email_template"],
  ["SLACK_SEND_MESSAGE"],
  ["STRIPE_LIST_CHARGES"],
  ["STRIPE_CREATE_PAYMENT_LINK"],
  ["STRIPE_CREATE_CUSTOMER"],
  ["tools.stripe.refunds.list"],
  ["get_purchase_quote"],
  ["create_purchase_order"],
  ["capture_screenshot"],
  ["GITHUB_CREATE_ISSUE"],
])("asks nothing more for %s", (name) => {
  expect(mandatoryAppAction(name)).toBeUndefined();
  expect(toolAllowsStandingApproval(name)).toBe(true);
});

it("reads the app of an MCP server from the product's catalog", () => {
  expect(mcpCatalogApp("https://mcp.stripe.com/")).toBe("stripe");
  expect(mcpCatalogApp("https://gmailmcp.googleapis.com/mcp/v1")).toBe("gmail");
  expect(mcpCatalogApp("https://mcp.stripe.com.example.test")).toBeUndefined();
  expect(mcpCatalogApp(undefined)).toBeUndefined();
});

it("saves no permanent yes for them, and leaves other installations alone", () => {
  expect(toolAllowsStandingApproval("GMAIL_SEND_EMAIL")).toBe(false);
  vi.stubEnv("SECONDFIRE_PILOT", "");
  expect(mandatoryAppAction("GMAIL_SEND_EMAIL")).toBeUndefined();
  expect(toolAllowsStandingApproval("GMAIL_SEND_EMAIL")).toBe(true);
});
