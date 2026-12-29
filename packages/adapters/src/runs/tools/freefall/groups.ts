import type { ToolBatch } from "@secondfire/adapter-kit";
import { isRecord } from "@secondfire/core";
import type { Unshowable } from "./mandatory-actions.prompt.js";

type Shape = Pick<ToolBatch, "items" | "action" | "arguments" | "acceptsSingle">;

interface GroupEntry {
  action: string;
  args: unknown;
}

/** An object, or the JSON text of one. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "string") return isRecord(value) ? value : undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Every action a group runs with its own arguments, repeated ones included. */
export function groupEntries(shape: Shape, args: Record<string, unknown>): GroupEntry[] {
  const value = args[shape.items];
  const items = Array.isArray(value) ? value : shape.acceptsSingle ? [value] : [];
  return items.map((item: unknown) => {
    const entry = isRecord(item) ? item : {};
    const action = entry[shape.action];
    return {
      action: typeof action === "string" ? action.trim() : "",
      args: entry[shape.arguments],
    };
  });
}

// The two group formats the connectors use; a group of either kind can carry the other.
const GROUPS = [
  { items: "tools", action: "tool_slug" },
  { items: "calls", action: "path" },
];

function runsGroup(value: unknown, depth = 0): boolean {
  if (depth > 8) return true;
  if (typeof value === "string") {
    const parsed = /^\s*[[{]/.test(value) ? parse(value) : undefined;
    return parsed !== undefined && runsGroup(parsed, depth + 1);
  }
  if (Array.isArray(value)) return value.some((item) => runsGroup(item, depth + 1));
  if (!isRecord(value)) return false;
  const holds = ({ items, action }: (typeof GROUPS)[number]) => {
    const raw = value[items];
    const inner = typeof raw === "string" ? parse(raw) : raw;
    return [inner].flat().some((item) => isRecord(item) && typeof item[action] === "string");
  };
  return GROUPS.some(holds) || Object.values(value).some((item) => runsGroup(item, depth + 1));
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const bare = (name: string) => name.split(/__|\./).at(-1)!.toLowerCase();

/** Why nobody can be asked about this group: an entry names no action, or runs a group itself. */
export function unclearGroup(
  name: string,
  shape: Shape,
  args: Record<string, unknown>,
): Extract<Unshowable, "unnamed" | "nested"> | undefined {
  const entries = groupEntries(shape, args);
  if (!entries.length || entries.some(({ action }) => !/[\p{L}\p{N}]/u.test(action)))
    return "unnamed";
  return entries.some((entry) => bare(entry.action) === bare(name) || runsGroup(entry.args))
    ? "nested"
    : undefined;
}
