import { isSecondfirePilot } from "../deployment/secondfire-env.js";
import { MCP_SOURCE_PRESETS } from "../integrations/mcp-source-presets.js";
import type { AppOperations } from "./secondfire-app-operations.js";
import { COMMON_OPERATIONS, KNOWN_APPS } from "./secondfire-app-operations.js";

/** The mandatory confirmations an app action can need, named after the built-in tool they match. */
export type MandatoryAppAction = "send_email" | "delete_email" | "paid_request";
const KINDS = ["send_email", "delete_email", "paid_request"] as const;

/** An operation of one known app. */
interface AppOperation {
  app: string;
  /** Loose spellings, from the whole name to its last step, to recognize what a person confirms. */
  keys: readonly string[];
  /** Exact spellings, words in order, to recognize what may pass without asking. */
  names: readonly string[];
}

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

const split = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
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

const singular = (word: string) => {
  if (word.length < 4 || !/[^s]s$/.test(word)) return word;
  if (/[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`;
  return word.slice(0, /(?:ss|x|ch|sh)es$/.test(word) ? -2 : -1);
};
const ALIASES = Object.entries(KNOWN_APPS).map(([app, { aliases }]) => ({
  app,
  aliases: aliases.map((alias) => alias.split("_").map(singular)),
}));
const FILLER = words("a an the me user v1 v2 v3 rest mcp tool installed");
const ARTICLES = words("a an the all my");

const at = (tokens: readonly string[], part: readonly string[], index: number) =>
  part.every((word, offset) => tokens[index + offset] === word);

/**
 * How operations are compared: the set of their words without the app's own name, so order, case,
 * separators, prefixes and plurals never change the answer.
 */
export function operationKey(name: string, app: string): string {
  let tokens = split(name).map(singular);
  for (const alias of ALIASES.find((known) => known.app === app)?.aliases ?? []) {
    for (let index = 0; index + alias.length <= tokens.length; )
      if (tokens.length > alias.length && at(tokens, alias, index))
        tokens = tokens.toSpliced(index, alias.length);
      else index += 1;
  }
  const said = tokens.filter((word) => !FILLER.has(word));
  return [...new Set(said.length > 1 ? said : tokens)].sort().join(" ");
}

function appsIn(name: string | undefined, prefixOnly = false): string[] {
  const tokens = split(name ?? "").map(singular);
  return ALIASES.filter(({ aliases }) =>
    aliases.some((alias) =>
      prefixOnly ? at(tokens, alias, 0) : tokens.some((_, index) => at(tokens, alias, index)),
    ),
  ).map(({ app }) => app);
}

/**
 * The words of an operation in their order, without its app's name in front. Nothing else is
 * dropped but articles, so a word nobody expected is a different operation.
 */
export function operationName(name: string, app: string): string {
  let tokens = split(name).map(singular);
  for (const alias of ALIASES.find((known) => known.app === app)?.aliases ?? [])
    if (tokens.length > alias.length && at(tokens, alias, 0)) tokens = tokens.slice(alias.length);
  return tokens.filter((word) => !ARTICLES.has(word)).join(" ");
}

const READ_METHODS = words("get list search retrieve");

/**
 * A gateway's path names the app, sometimes an account of it, then the operation. A step that
 * could be an action is no account. A last step that is only a reading verb comes first, so
 * `messages.list` reads `list messages`; without the dots "tag lists" would read as a read.
 */
function exactNames(path: readonly string[], app: string): string[] {
  const at = path.findIndex((step) => appsIn(step, true).includes(app));
  const spelled = (steps: readonly string[]) => {
    const method = steps.at(-1)!.toLowerCase();
    const ordered =
      steps.length > 1 && READ_METHODS.has(method) ? [method, ...steps.slice(0, -1)] : steps;
    return operationName(ordered.join("."), app);
  };
  if (at < 0 || at === path.length - 1) return [spelled(path.slice(Math.max(at, 0)))];
  const own = path.slice(at + 1);
  const account = own.length > 1 && !split(own[0]!).some((word) => ACTS.has(word));
  return [spelled(own), ...(account ? [spelled(own.slice(1))] : [])];
}

const listed = new Map<string, ReadonlyMap<string, MandatoryAppAction>>();

/** What the lists say an operation does, when a person must confirm it every time. */
export function listedAs(app: string, key: string): MandatoryAppAction | undefined {
  let keys = listed.get(app);
  if (!keys) {
    const own: AppOperations = KNOWN_APPS[app]!;
    const entries = KINDS.flatMap((kind) =>
      [...COMMON_OPERATIONS[kind], ...(own[kind] ?? [])].map(
        (name) => [operationKey(name, app), kind] as const,
      ),
    );
    // An app's own list comes after the common names, and so has the last word.
    keys = new Map(entries);
    listed.set(app, keys);
  }
  return keys.get(key);
}

/**
 * The known apps an operation can belong to. `app` is the app the server resolved for the call; the
 * name can also say it, as a server slug, as a prefix, or as a step of a gateway's path such as
 * `tools.gmail.messages.send`.
 */
export function appOperations(name: string, app?: string): AppOperation[] {
  if (!isSecondfirePilot()) return [];
  const own = named(name);
  const path = own.action.split(".");
  const apps = new Set([
    ...appsIn(app),
    ...appsIn(own.app),
    ...path.flatMap((step) => appsIn(step, true)),
  ]);
  return [...apps].map((known) => ({
    app: known,
    // A path can carry account names before the operation, so each shorter ending counts too.
    keys: path.map((_, index) => operationKey(path.slice(index).join("."), known)),
    names: exactNames(path, known),
  }));
}

/** The product's own catalog says which app answers at an MCP address. */
export function mcpCatalogApp(endpoint: string | null | undefined): string | undefined {
  const host = URL.parse(endpoint ?? "")?.hostname.replace(/\.$/, "");
  return host && MCP_SOURCE_PRESETS.find(({ url }) => URL.parse(url ?? "")?.hostname === host)?.id;
}

const READS = words("get list search find fetch read view show describe count lookup retrieve");
const PAYS = words("pay buy purchase charge refund");
const ACTS = new Set([
  ...PAYS,
  ...words(`
    send reply forward delete trash destroy purge create confirm execute issue make process submit
    update cancel capture
  `),
]);
const MAIL = words("email emails mail mails");
const JOINS = words("and or then");
const DELETES = words("delete trash destroy purge");
const NOT_THE_MAIL = words(`
  address addresses alias draft drafts domain domains filter filters label labels rule rules
  signature signatures template templates webhook webhooks
`);

/**
 * What the name of an unlisted action says it does. Without a list only a name that says mail, or
 * that starts by paying, is recognized.
 */
export function guessedAppAction(name: string): MandatoryAppAction | undefined {
  if (!isSecondfirePilot()) return;
  const { action } = named(name);
  const tokens = split(action);
  const has = (set: ReadonlySet<string>) => tokens.some((token) => set.has(token));
  const is = (token: string) => tokens.includes(token);
  const last = split(action.split(".").at(-1)!)[0] ?? "";
  const reads =
    READS.has(last) || READS.has(tokens.find((token) => READS.has(token) || ACTS.has(token)) ?? "");
  // "Find and send" still sends.
  if (!has(ACTS) || (reads && !has(JOINS))) return;
  const answers = (is("reply") || is("forward")) && !is("draft") && !is("drafts");
  if ((is("send") || answers) && has(MAIL)) return "send_email";
  if (has(DELETES) && has(MAIL) && !has(NOT_THE_MAIL)) return "delete_email";
  // Only the leading word: "create_purchase_order" pays for nothing.
  return [tokens[0]!, last].some((word) => PAYS.has(word)) && !has(READS)
    ? "paid_request"
    : undefined;
}

/**
 * What the name alone says a person must confirm every time, for what is decided without a call,
 * such as whether a permanent rule can be saved. The gate also reads the arguments and asks for
 * everything else a known app does, except its listed reads and small changes.
 */
export function mandatoryAppAction(name: string, app?: string): MandatoryAppAction | undefined {
  const known = appOperations(name, app);
  if (known.length === 0) return guessedAppAction(name);
  const found = known.flatMap((operation) =>
    operation.keys.map((key) => listedAs(operation.app, key)),
  );
  return KINDS.find((kind) => found.includes(kind));
}
