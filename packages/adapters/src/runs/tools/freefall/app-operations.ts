import type { AppOperation, MandatoryAppAction } from "@secondfire/core";
import { appOperations, guessedAppAction, listedAs, operationKey } from "@secondfire/core";
import { SAFE_MAIL_OPERATIONS } from "./safe-mail-operations.js";
import { SAFE_PAYMENT_OPERATIONS } from "./safe-payment-operations.js";

export interface SafeOperations {
  reads: readonly string[];
  changes?: readonly string[];
}

/** An operation of a known app that no list names. */
export type UnlistedAction = "unlisted";

export const SAFE_OPERATIONS: Readonly<Record<string, SafeOperations>> = {
  ...SAFE_MAIL_OPERATIONS,
  ...SAFE_PAYMENT_OPERATIONS,
};

const safeKeys = new Map<string, ReadonlySet<string>>();
function isSafe(app: string, key: string): boolean {
  let known = safeKeys.get(app);
  if (!known) {
    const { reads = [], changes = [] } = SAFE_OPERATIONS[app] ?? {};
    known = new Set([...reads, ...changes].map((name) => operationKey(name, app)));
    safeKeys.set(app, known);
  }
  return known.has(key);
}

/** The first list that names the operation, from its whole path to its last step. */
function lookUp({ app, keys }: AppOperation): ReturnType<typeof listedAs> | "safe" {
  for (const key of keys) {
    const found = listedAs(app, key) ?? (isSafe(app, key) ? ("safe" as const) : undefined);
    if (found) return found;
  }
  return undefined;
}

const tokens = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const TRASH = new Set(
  "trash bin junk junkemail spam delete deleted deleteditems recoverableitemsdeletions".split(" "),
);
const SAFE_FOLDERS = new Set("inbox archive drafts sentitems".split(" "));

/** Every value in the arguments with the key it sits under, inside JSON text too. */
function* values(input: unknown, key = "", depth = 0): Generator<[string, unknown]> {
  if (depth > 8) return;
  if (typeof input === "string" && /^\s*[[{]/.test(input)) {
    try {
      yield* values(JSON.parse(input), key, depth + 1);
      return;
    } catch {
      // Plain text that starts like JSON.
    }
  }
  if (Array.isArray(input)) for (const item of input) yield* values(item, key, depth + 1);
  else if (input && typeof input === "object")
    for (const [name, value] of Object.entries(input)) yield* values(value, name, depth + 1);
  else yield [key, input];
}

/**
 * Whether a label or folder change can put the email in the trash or in spam, which empty
 * themselves. `target` says the operation always has a destination, so one it does not show asks.
 */
function trashes(args: unknown, target: boolean): boolean {
  let destination = false;
  for (const [key, value] of values(args)) {
    const name = tokens(key);
    if (typeof value !== "string" || name.some((word) => word === "remove" || word === "source"))
      continue;
    const said = tokens(value);
    if (said.some((word) => TRASH.has(word)) && !said.includes("not")) return true;
    if (!name.some((word) => /^(?:dest|folder|mailbox|target)/.test(word))) continue;
    destination = true;
    // A folder id says nothing about the folder, so only the well-known names are trusted.
    if (!SAFE_FOLDERS.has(said.join(""))) return true;
  }
  return args === undefined || (target && !destination);
}

/** A harmless change can still be told to write to people, such as `notify_customer: true`. */
const writesToPeople = (args: unknown) =>
  [...values(args)].some(
    ([key, value]) =>
      (value === true || value === "true") &&
      tokens(key).some((word) => word === "send" || word === "notify"),
  );

/**
 * What an app action needs confirmed. For an app in `KNOWN_APPS` the lists decide and an operation
 * that is in none asks unless it is declared a read; for the others only the name can tell.
 */
export function appAction(
  name: string,
  app: string | undefined,
  call: { args?: unknown; readOnly?: boolean },
): MandatoryAppAction | UnlistedAction | undefined {
  const known = appOperations(name, app);
  if (known.length === 0) return guessedAppAction(name);
  const found = known.map(lookUp);
  const listed = found.find((kind) => kind && kind !== "moves" && kind !== "safe");
  if (listed) return listed as MandatoryAppAction;
  if (found.includes("moves"))
    return trashes(call.args, tokens(name).includes("move")) ? "delete_email" : undefined;
  if (found.includes("safe")) return writesToPeople(call.args) ? "send_email" : undefined;
  return call.readOnly ? undefined : (guessedAppAction(name) ?? "unlisted");
}
