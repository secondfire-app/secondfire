import * as z from "zod";
import { Id, IsoDate } from "../ids.js";

// The last scanned message, even when none of its cards were for the viewer.
// A sequence number is unique within one thread.
const Position = z.object({
  createdAt: IsoDate,
  seq: z.number().int().nonnegative(),
  threadId: Id,
});

/** Ask for the pending cards this viewer can answer. A page never splits a message. */
export const HomeRequestPage = z.object({ before: Position.optional() });

/** The first page also includes computer requests, which have no approval card. */
export const HomeRequests = z.object({
  takeovers: z.array(z.object({ threadId: Id, botId: Id, groupId: Id.nullable() })),
  next: Position.optional(),
});
