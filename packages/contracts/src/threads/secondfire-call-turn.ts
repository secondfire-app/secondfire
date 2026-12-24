import { z } from "zod";

/** What an app adds to a turn spoken on a call. Servers that predate it drop it. */
export const CallTurnInput = z.object({
  /** Random, new for every turn: the server logs its times under it, as the app does. */
  key: z.uuid(),
  /** The caller cut off the bot's last reply after hearing this much of it, maybe nothing. */
  heard: z.string().max(500).optional(),
});
export type CallTurnInput = z.infer<typeof CallTurnInput>;

export const callTurnFields = { callTurn: CallTurnInput.optional() };
