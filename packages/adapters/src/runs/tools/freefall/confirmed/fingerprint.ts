import { createHash } from "node:crypto";
import { stableJsonValue } from "@secondfire/core/node/approval-effect-key";
import type { OutgoingFile } from "./attachments.js";

/** Everything that decides what one action does. */
interface Decides {
  action: string;
  args: unknown;
  /** The account, by the reference the connector uses. */
  ref?: string;
  /** What the server read of the email a code stands for. */
  seen?: string;
  files?: readonly OutgoingFile[];
}

/** The one fingerprint of an action: the card keeps it and the call about to leave must match it. */
export function fingerprintOf({ action, args, ref, seen, files = [] }: Decides): string {
  const decides = [action, args, ref ?? null, seen ?? null, files];
  return createHash("sha256").update(stableJsonValue(decides)).digest("hex");
}
