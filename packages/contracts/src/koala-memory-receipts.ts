import { oc } from "@orpc/contract";
import * as z from "zod";
export const MemoryReceiptOriginSchema = z.enum([
  "person",
  "routine",
  "external",
  "agent",
  "other",
]);
export type MemoryReceiptOrigin = z.infer<typeof MemoryReceiptOriginSchema>;

export const MemoryReceiptSchema = z.object({
  id: z.string(),
  botId: z.string().nullable(),
  botName: z.string().nullable(),
  userName: z.string().nullable(),
  sourceAuthorName: z.string().nullable(),
  toolName: z.string(),
  startedByPerson: z.boolean(),
  originType: MemoryReceiptOriginSchema,
  routineName: z.string().nullable(),
  createdAt: z.string(),
  sourceThreadId: z.string().nullable(),
  sourceMessageId: z.string().nullable(),
});
export type MemoryReceipt = z.infer<typeof MemoryReceiptSchema>;
export const memoryReceiptsContract = {
  list: oc
    .input(z.object({ path: z.string().min(1).max(512) }))
    .output(z.object({ receipts: z.array(MemoryReceiptSchema).max(20) })),
};
