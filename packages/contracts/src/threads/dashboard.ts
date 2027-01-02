import * as z from "zod";
import { Id, IsoDate } from "../ids.js";
import { MessageBlock } from "./message-blocks.js";
import { HomeRequestPage, HomeRequests } from "./secondfire-home-requests.js"; // SECONDFIRE: look

export type * from "./secondfire-company-requests.js"; // SECONDFIRE: look
export type * from "./secondfire-home-mail.js"; // SECONDFIRE: home-send

export const DASHBOARD_CARD_KINDS = [
  "ask",
  "choice",
  "mcp_approval",
  "app_connect",
  "tool_question",
] as const;
const DashboardCardKindSchema = z.enum(DASHBOARD_CARD_KINDS);
export type DashboardCardKind = z.infer<typeof DashboardCardKindSchema>;

const DashboardCardStatusSchema = z.enum(["pending", "resolved"]);
export type DashboardCardStatus = z.infer<typeof DashboardCardStatusSchema>;

/** Validates as MessageBlock at runtime without expanding its full 35-variant Zod AST into AppContract. */
const DashboardCardBlockSchema = z.custom<MessageBlock>(
  (value) => MessageBlock.safeParse(value).success,
);

const DashboardCardItemSchema = z.object({
  id: z.string(),
  messageId: Id,
  seq: z.number().int().nonnegative(),
  blockIndex: z.number().int().nonnegative(),
  threadId: Id,
  botId: Id,
  botName: z.string(),
  botAvatarColor: z.string(),
  groupId: Id.nullable(),
  groupName: z.string().nullable(),
  runId: Id.nullable(),
  runStatus: z.string().nullable(),
  trigger: z.string().nullable(),
  createdAt: IsoDate,
  status: DashboardCardStatusSchema,
  kind: DashboardCardKindSchema,
  title: z.string(),
  block: DashboardCardBlockSchema,
  canAnswer: z.boolean(),
  approvalDeadline: IsoDate.optional(), // SECONDFIRE: look
});
export type DashboardCardItem = z.infer<typeof DashboardCardItemSchema>;

export const DashboardListInputSchema = z
  .object({
    status: DashboardCardStatusSchema.default("pending"),
    botId: Id.optional(),
    home: HomeRequestPage.optional(), // SECONDFIRE: look
    limit: z.number().int().min(1).max(100).default(50),
  })
  .optional();
export type DashboardListInput = z.infer<typeof DashboardListInputSchema>;

export const DashboardListOutputSchema = z.object({
  home: HomeRequests.optional(), // SECONDFIRE: look
  items: z.array(DashboardCardItemSchema),
  pendingCount: z.number().int().nonnegative(),
  bots: z.array(z.object({ id: Id, name: z.string() })),
});
export type DashboardListOutput = z.infer<typeof DashboardListOutputSchema>;

export const DashboardDismissInputSchema = z.object({
  messageId: Id,
  blockIndex: z.number().int().nonnegative(),
});
export type DashboardDismissInput = z.infer<typeof DashboardDismissInputSchema>;

export const DashboardDismissOutputSchema = z.object({
  ok: z.literal(true),
  status: z.enum(["dismissed", "already_resolved"]),
});
export type DashboardDismissOutput = z.infer<typeof DashboardDismissOutputSchema>;
