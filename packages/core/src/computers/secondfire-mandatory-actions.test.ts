import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PURCHASE_CONNECTOR_SLUGS } from "../integrations/mcp-source-presets.js";
import { toolAllowsStandingApproval } from "../runs/action-approval.js";
import { KNOWN_APPS } from "./secondfire-app-operations.js";
import { mandatoryAppAction, mcpCatalogApp } from "./secondfire-mandatory-actions.js";

beforeEach(() => vi.stubEnv("SECONDFIRE_PILOT", "1"));
afterEach(() => vi.unstubAllEnvs());

it.each([
  ["GMAIL_SEND_EMAIL", undefined, "send_email"],
  ["send_message", "gmail", "send_email"],
  ["sendMail", "microsoft_outlook", "send_email"],
  ["microsoft_outlook-reply-to-message", "microsoft_outlook", "send_email"],
  ["send_campaign", "mailchimp", "send_email"],
  ["mailchimp_post_campaigns_id_actions_schedule", undefined, "send_email"],
  ["post-v3-domain-messages", "mailgun", "send_email"],
  ["tools.gmail.work.users.messages.send", undefined, "send_email"],
  ['app-tool/["pipedream","gmail","gmail-send-email"]', undefined, "send_email"],
  ["STRIPE_SEND_INVOICE", undefined, "send_email"],
  ["GMAIL_MOVE_TO_TRASH", undefined, "delete_email"],
  ["tools.gmail.users.threads.trash", undefined, "delete_email"],
  ["delete_email", "fastmail", "delete_email"],
  ["mcp__my_stripe__create_refund", undefined, "paid_request"],
  ["pay_order", "paypal", "paid_request"],
  ["tools.stripe.payment_intents.create", undefined, "paid_request"],
  // Without a list only the name can tell.
  ["mcp__office__sendEmail", undefined, "send_email"],
  ["mcp__office__delete_email", undefined, "delete_email"],
  ["mcp__domains__buy_domain", undefined, "paid_request"],
])("recognizes %s in %s as %s", (name, app, action) => {
  expect(mandatoryAppAction(name, app)).toBe(action);
  if (!app) expect(toolAllowsStandingApproval(name)).toBe(false);
});

it.each([
  ["GMAIL_FETCH_EMAILS"],
  ["GMAIL_LIST_SEND_AS"],
  ["GMAIL_CREATE_EMAIL_DRAFT"],
  ["OUTLOOK_CREATE_DRAFT_REPLY"],
  ["GMAIL_UNTRASH_MESSAGE"],
  ["tools.gmail.users.messages.list"],
  ["delete_email_template"],
  ["SLACK_SEND_MESSAGE"],
  ["STRIPE_LIST_CHARGES"],
  ["STRIPE_CREATE_PAYMENT_LINK"],
  ["tools.stripe.refunds.list"],
  ["get_purchase_quote"],
  ["create_purchase_order"],
  ["capture_screenshot"],
])("sees nothing mandatory in the name %s", (name) => {
  expect(mandatoryAppAction(name)).toBeUndefined();
  expect(toolAllowsStandingApproval(name)).toBe(true);
});

it("knows every app the product treats as a payment app", () => {
  for (const app of PURCHASE_CONNECTOR_SLUGS) expect(KNOWN_APPS).toHaveProperty(app);
});

it("reads the app of an MCP server from the product's catalog", () => {
  expect(mcpCatalogApp("https://mcp.stripe.com/")).toBe("stripe");
  expect(mcpCatalogApp("https://gmailmcp.googleapis.com/mcp/v1")).toBe("gmail");
  expect(mcpCatalogApp("https://mcp.stripe.com.example.test")).toBeUndefined();
  expect(mcpCatalogApp(undefined)).toBeUndefined();
});

it("leaves other installations alone", () => {
  vi.stubEnv("SECONDFIRE_PILOT", "");
  expect(mandatoryAppAction("GMAIL_SEND_EMAIL")).toBeUndefined();
  expect(toolAllowsStandingApproval("GMAIL_SEND_EMAIL")).toBe(true);
});
