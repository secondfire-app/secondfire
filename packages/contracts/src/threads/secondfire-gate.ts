import * as z from "zod";

/** What the server knows about an approval card and its answer. Absent on a card of an older version. */
export const SecondfireGateSchema = z.object({
  /** The action needs a yes every time, so an app shows the whole card above its buttons. */
  mandatory: z.literal(true).optional(),
  /** An answer after this time is refused, even before the job that closes the card has run. */
  expiresAt: z.number().int().positive().optional(),
});
