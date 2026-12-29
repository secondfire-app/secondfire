import * as z from "zod";

/** What the server knows about an approval card and its answer. Absent on a card of an older version. */
export const SecondfireGateSchema = z.object({
  /** The action needs a yes every time, so an app shows the whole card above its buttons. */
  mandatory: z.literal(true).optional(),
  /** The one time the card ends: written on it, used by the job that closes it and by its answer. */
  expiresAt: z.number().int().positive().optional(),
  /** The fingerprint of the account and the email the server put on the card, checked after the yes. */
  seen: z.string().max(100).optional(),
});
