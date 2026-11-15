import { oc } from "@orpc/contract";
import { z } from "zod";
import { Id } from "./ids.js";

export const PersonCallRangeSchema = z.object({
  start: z.number().int().min(0).max(200_000),
  end: z.number().int().min(1).max(200_000),
});
export const PersonMentionSchema = z.object({
  kind: z.literal("user"),
  id: Id,
  ranges: z.array(PersonCallRangeSchema).max(128).optional(),
});
export const PersonCallSchema = z.object({
  messageId: Id,
  userId: Id,
  ranges: z.array(PersonCallRangeSchema),
});
export type PersonCall = z.infer<typeof PersonCallSchema>;
export const personCallsContract = {
  list: oc
    .input(z.object({ threadId: Id, messageIds: z.array(Id).min(1).max(200) }))
    .output(z.array(PersonCallSchema)),
  unread: oc.output(
    z.array(z.object({ threadId: Id, botId: Id.nullable(), groupId: Id.nullable() })),
  ),
};
