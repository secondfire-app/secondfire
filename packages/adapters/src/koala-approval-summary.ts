import type { KoalaApprovalSummary } from "@rakazo/contracts";
import { BUILTIN_TOOL_NAMES } from "@rakazo/contracts";
import { redactSecrets } from "@rakazo/core";

const builtins = new Set<string>(BUILTIN_TOOL_NAMES);
const sensitiveKey = /password|secret|token|authorization|cookie|api[_-]?key|credential/i;
const writeVerb = "send|create|update|write|edit|add|set|post|publish|upload|move|delete|remove";
const normalize = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Namespaced tools identify their server without consulting a model or another service. */
function connector(toolName: string) {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName);
  if (mcp) return { server: mcp[1]!, tool: mcp[2]! };
  if (builtins.has(toolName)) return undefined;
  const match = new RegExp(`^(.+?)[_.-]((?:${writeVerb})[_.-].+)$`, "i").exec(normalize(toolName));
  return match ? { server: match[1]!, tool: match[2]! } : undefined;
}

/** Only the arguments going into the action are used. The original detail is left untouched. */
export function koalaApprovalSummary(
  toolName: string,
  args: Record<string, unknown>,
  secrets: readonly string[],
): KoalaApprovalSummary | undefined {
  const clean = (value: string, limit = 500) => {
    const text = redactSecrets(value, secrets);
    return text.length > limit ? `${text.slice(0, limit)}…` : text;
  };
  const text = (value: unknown): string => {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) return value.map(text).filter(Boolean).join(", ");
    if (!value || typeof value !== "object") return "";
    const item = record(value);
    return text(item.emailAddress ?? item.address ?? item.email ?? item.content);
  };
  const first = (values: Record<string, unknown>, keys: string[]) =>
    keys.map((key) => text(values[key])).find(Boolean);
  const route = connector(toolName);
  const action = normalize(route?.tool ?? toolName);
  const email =
    /(?:^|_)(?:send|reply|forward)_?(?:email|mail)(?:_|$)/.test(action) ||
    (route &&
      /gmail|outlook|email|mail/i.test(route.server) &&
      /^(?:send|reply|forward)(?:_|$)/.test(action));
  if (email) {
    const values = Object.keys(record(args.message)).length ? record(args.message) : args;
    const recipients = [
      "to",
      "cc",
      "bcc",
      "recipients",
      "toRecipients",
      "ccRecipients",
      "bccRecipients",
      "recipient_email",
    ]
      .flatMap((key) => text(values[key]) || [])
      .join(", ");
    const subject = first(values, ["subject"]);
    const preview = first(values, ["text", "body", "body_text", "content", "message"]);
    return {
      kind: "email",
      target: clean(recipients),
      ...(subject ? { subject: clean(subject) } : {}),
      ...(preview ? { preview: clean(preview, 240) } : {}),
    };
  }
  if (toolName === "delete_email" || (route && /(?:^|_)(?:delete|remove)(?:_|$)/.test(action))) {
    const target = first(args, [
      "name",
      "title",
      "ids",
      "id",
      "message_ids",
      "message_id",
      "email_id",
      "file_id",
      "path",
      "url",
    ]);
    return { kind: "delete", target: clean(target ?? toolName) };
  }
  if (toolName === "service_call" && typeof args.service === "string" && args.service.trim()) {
    return { kind: "service", target: clean(args.service) };
  }
  if (
    (toolName === "web_fetch" && String(args.method ?? "GET").toUpperCase() !== "GET") ||
    toolName === "service_call" ||
    toolName === "paid_request"
  ) {
    if (typeof args.url !== "string") return undefined;
    try {
      return { kind: "request", target: clean(new URL(args.url).host) };
    } catch {
      // A redacted URL must stay redacted; never guess a missing destination.
      return args.url === "[redacted]" ? { kind: "request", target: args.url } : undefined;
    }
  }
  if (!route || !new RegExp(`^(?:${writeVerb})(?:_|$)`).test(action)) return undefined;
  const shortArgs = Object.entries(args)
    .filter(
      ([key, value]) =>
        !sensitiveKey.test(key) && ["string", "number", "boolean"].includes(typeof value),
    )
    .map(([key, value]) => ({ key: clean(key, 80), value: redactSecrets(String(value), secrets) }))
    .sort((left, right) => left.value.length - right.value.length)
    .slice(0, 3)
    .map(({ key, value }) => `${key}: ${clean(value, 120)}`);
  return {
    kind: "tool",
    target: clean(route.tool),
    server: clean(route.server),
    arguments: shortArgs,
  };
}
