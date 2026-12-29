import { isSecondfirePilot } from "../deployment/secondfire-env.js";
import {
  MCP_SOURCE_PRESETS,
  PURCHASE_CONNECTOR_SLUGS,
} from "../integrations/mcp-source-presets.js";

/** The mandatory confirmations an app action can need, named after the built-in tool they match. */
export type MandatoryAppAction = "send_email" | "delete_email" | "paid_request";

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

// App names as the connectors spell them, with every separator written as "_".
const MAIL_APPS = words(`
  gmail googlemail google_mail outlook microsoft_outlook fastmail zoho_mail
  resend sendgrid mailgun postmark mailchimp klaviyo inbox_zero
`);

const READS = words("get list search find fetch read view show describe count lookup retrieve");
// Outside a payment app "capture" is a screenshot, so only these pay on their own.
const PAYS_ANYWHERE = words("pay buy purchase charge refund");
const PAYS = new Set([...PAYS_ANYWHERE, "capture", "payout"]);
const ACTS = new Set([
  ...PAYS,
  ...words(`
    send reply forward delete trash destroy purge create confirm execute issue make process submit
    update cancel
  `),
]);
const STARTS_PAYMENT = words("create confirm execute issue make process submit send");
const PAYMENT = words(`
  payment payments intent intents charge charges refund refunds payout payouts transfer transfers
  subscription subscriptions
`);
const NOT_A_PAYMENT = words(`
  configuration link links method methods plan plans portal session sessions setup
`);
const MAIL = words("email emails mail mails");
const MAIL_IN_APP = words("message messages thread threads conversation conversations");
const JOINS = words("and or then");
const DELETES = words("delete trash destroy purge");
const NOT_THE_MAIL = words(`
  address addresses alias draft drafts domain domains filter filters label labels rule rules
  signature signatures template templates webhook webhooks
`);

const split = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A saved rule can name the tool inside its app (`app-tool/[…]`) or server (`mcp__slug__tool`). */
function named(name: string): { app?: string; action: string } {
  if (name.startsWith("app-tool/")) {
    const parts = name.slice("app-tool/".length).match(/"(?:[^"\\]|\\.)*"/g) ?? [];
    const [app, action] = parts.slice(-2).map((part) => part.slice(1, -1));
    if (app && action) return { app, action };
  }
  const server = /^mcp__(.+?)__(.+)$/i.exec(name);
  return server ? { app: server[1], action: server[2]! } : { action: name };
}

function knownApp(name: string | undefined): string | undefined {
  const slug = split(name ?? "").join("_");
  return [...MAIL_APPS, ...PURCHASE_CONNECTOR_SLUGS].find(
    (app) => slug === app || slug.startsWith(`${app}_`),
  );
}

/** The product's own catalog says which app answers at an MCP address. */
export function mcpCatalogApp(endpoint: string | null | undefined): string | undefined {
  const host = URL.parse(endpoint ?? "")?.hostname.replace(/\.$/, "");
  return host && MCP_SOURCE_PRESETS.find(({ url }) => URL.parse(url ?? "")?.hostname === host)?.id;
}

/**
 * What an app action does, when it is one a person must confirm every time. `app` is the app the
 * server resolved for the call; without it the app is read from the name. In a mail or payment app
 * the product knows, a verb is enough. Elsewhere the name itself must say mail or start by paying.
 */
export function mandatoryAppAction(name: string, app?: string): MandatoryAppAction | undefined {
  if (!isSecondfirePilot()) return;
  const own = named(name);
  // A gateway names an action by its path, such as `tools.gmail.messages.send`.
  const path = own.action.split(".");
  const known =
    knownApp(app) ?? knownApp(own.app) ?? path.map(knownApp).find((found) => found !== undefined);
  let tokens = split(own.action);
  const prefix = known?.split("_") ?? [];
  if (prefix.length && prefix.every((part, index) => tokens[index] === part))
    tokens = tokens.slice(prefix.length);
  const has = (set: ReadonlySet<string>) => tokens.some((token) => set.has(token));
  const is = (token: string) => tokens.includes(token);

  const last = split(path.at(-1)!)[0] ?? "";
  const reads =
    READS.has(last) || READS.has(tokens.find((token) => READS.has(token) || ACTS.has(token)) ?? "");
  const verb = tokens.find((token) => ACTS.has(token));
  // "Find and send" still sends.
  if (!verb || (reads && !has(JOINS))) return;

  const mailApp = known !== undefined && MAIL_APPS.has(known);
  const sendAs = tokens.some((token, index) => token === "send" && tokens[index + 1] === "as");
  const answers = (is("reply") || is("forward")) && !is("draft") && !is("drafts");
  if (((is("send") && !sendAs) || answers) && (mailApp || has(MAIL))) return "send_email";
  if (has(DELETES) && !has(NOT_THE_MAIL)) {
    if (has(MAIL) || (mailApp && (is("trash") || has(MAIL_IN_APP)))) return "delete_email";
  }
  if (known !== undefined && PURCHASE_CONNECTOR_SLUGS.has(known)) {
    if (PAYS.has(verb)) return "paid_request";
    if (STARTS_PAYMENT.has(verb) && has(PAYMENT) && !has(NOT_A_PAYMENT)) return "paid_request";
  }
  // Only the leading word: "create_purchase_order" pays for nothing.
  return [tokens[0]!, last].some((word) => PAYS_ANYWHERE.has(word)) && !has(READS)
    ? "paid_request"
    : undefined;
}
