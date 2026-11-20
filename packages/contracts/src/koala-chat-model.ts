import { z } from "zod";
import { Id, ThinkingLevelSchema } from "./ids.js";
import { ModelRoleChoiceSchema } from "./models/model-roles.js";

/** Koala: a personal choice follows an agent across threads, or one whole group. */
export const ChatModelTargetSchema = z.union([
  z.object({ botId: Id }).strict(),
  z.object({ groupId: Id }).strict(),
]);
export type ChatModelTarget = z.infer<typeof ChatModelTargetSchema>;
export const ChatModelOptionSchema = ModelRoleChoiceSchema.extend({
  name: z.string(),
  thinkingLevels: z.array(ThinkingLevelSchema),
});
export type ChatModelOption = z.infer<typeof ChatModelOptionSchema>;
export const ChatModelViewSchema = z.object({
  choice: ModelRoleChoiceSchema.nullable(),
  effective: ChatModelOptionSchema.nullable(),
  defaultModel: ChatModelOptionSchema.nullable(),
  defaultFromAgent: z.boolean(),
  connections: z.array(
    z.object({ id: Id, label: z.string(), models: z.array(ChatModelOptionSchema) }),
  ),
  unavailableModel: z.string().nullable(),
  noticeId: z.string().nullable(),
  unavailableChoice: ChatModelOptionSchema.nullable().optional(),
  /** Koala fork: the default (the agent's model, or the one from settings) Koala Gateway refuses. */
  defaultUnavailable: z.boolean().optional(),
});
export type ChatModelView = z.infer<typeof ChatModelViewSchema>;
export const ChatModelRequestSchema = z.object({
  target: ChatModelTargetSchema,
  expectedUserId: Id.optional(),
});
export const ChatModelSaveSchema = ChatModelRequestSchema.extend({
  choice: ModelRoleChoiceSchema.nullable(),
});
export const ChatModelNoticeSchema = ChatModelRequestSchema.extend({ noticeId: Id });
