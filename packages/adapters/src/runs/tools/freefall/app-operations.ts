import type { MandatoryAppAction } from "@secondfire/core";
import { appOperations, guessedAppAction, listedAs } from "@secondfire/core";
import { isAppChange } from "./app-changes.js";
import { isAppRead } from "./app-reads.js";
import { asRecord } from "./groups.js";

/** Something a known app does that is neither a listed read nor a listed small change. */
export type UnlistedAction = "unlisted";

/** Whether a known app's lists call it a read. Undefined for an app the lists do not know. */
export function isListedRead(name: string, app: string | undefined): boolean | undefined {
  const known = appOperations(name, app);
  if (known.length === 0) return undefined;
  return known.every(({ app: id, names }) => names.some((said) => isAppRead(id, said)));
}

const DELETES = new Set("trash spam deleteditems junkemail recoverableitemsdeletions".split(" "));
/** Only to say it on the card: the call asks in any case. */
const saysDelete = (args: unknown) =>
  Object.entries(asRecord(args) ?? {}).some(
    ([key, value]) =>
      /label|folder|dest/i.test(key) &&
      !/remove/i.test(key) &&
      [value].flat().some((item) => typeof item === "string" && DELETES.has(item.toLowerCase())),
  );

/**
 * What an app action needs confirmed. For an app in `KNOWN_APPS` everything asks except its listed
 * reads and small changes, whatever the connector declares; for the others only the name can tell.
 */
export function appAction(
  name: string,
  app: string | undefined,
  args?: unknown,
): MandatoryAppAction | UnlistedAction | undefined {
  const known = appOperations(name, app);
  if (known.length === 0) return guessedAppAction(name);
  for (const { app: id, keys } of known)
    for (const key of keys) {
      const listed = listedAs(id, key);
      if (listed) return listed;
    }
  const passes = known.every(({ app: id, names }) =>
    names.some((said) => isAppRead(id, said) || isAppChange(id, said, args)),
  );
  if (passes) return undefined;
  return saysDelete(args) ? "delete_email" : (guessedAppAction(name) ?? "unlisted");
}
