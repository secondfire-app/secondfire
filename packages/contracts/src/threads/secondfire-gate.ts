import * as z from "zod";

/** What the server knows about an approval card and its answer. Absent on a card of an older version. */
export const SecondfireGateSchema = z.object({
  /** The action needs a yes every time, so an app shows the whole card above its buttons. */
  mandatory: z.literal(true).optional(),
  /** The one time the card ends: written on it, used by the job that closes it and by its answer. */
  expiresAt: z.number().int().positive().optional(),
  /**
   * One fingerprint for each action of the card, in its order: everything that decides what it
   * does. The server computes it again right before that action leaves.
   */
  fingerprints: z.array(z.string().max(100)).max(1_000).optional(),
  /** The drafts this card would send, by every code that names them: nothing else may change them. */
  holds: z
    .array(
      z.object({
        ids: z.array(z.string().max(2_000)).max(4),
        thread: z.string().optional(),
        /** The mailbox it is in: the connector and its own reference of the account. */
        account: z.object({ connector: z.string(), ref: z.string() }).optional(),
      }),
    )
    .max(1_000)
    .optional(),
});
export type SecondfireGate = z.infer<typeof SecondfireGateSchema>;
