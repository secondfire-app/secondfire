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
export const PersonCallChatSchema = z.object({
  threadId: Id,
  botId: Id.nullable(),
  groupId: Id.nullable(),
  revision: z.string(),
  unread: z.boolean(),
});
export type PersonCallChat = z.infer<typeof PersonCallChatSchema>;
export const PersonCallRosterSchema = z.array(
  z.object({ spaceId: Id, chats: z.array(PersonCallChatSchema) }),
);
export type PersonCallRoster = z.infer<typeof PersonCallRosterSchema>;
export const personCallsContract = {
  list: oc
    .input(z.object({ threadId: Id, messageIds: z.array(Id).min(1).max(200) }))
    .output(z.array(PersonCallSchema)),
  unread: oc.input(z.object({}).optional()).output(z.array(PersonCallChatSchema)),
};

/** Empty identifiers are explicit absence only in this discriminated, run-free group receipt. */
export const PersonCallOnlyReceiptSchema = z.object({
  personCallOnly: z.literal(true),
  taskId: z.literal(""),
  runId: z.literal(""),
  seq: z.number().int(),
  runIds: z.tuple([]),
});
