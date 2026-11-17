import { oc } from "@orpc/contract";
import * as z from "zod";
import { KoalaUseOriginLabelSchema } from "./koala-use-ui.js";

export const MEMORY_SHEET_MAX_BYTES = 256 * 1024;
export const MEMORY_SHEET_MAX_COUNT = 2_000;
export const MemorySheetSchema = z.object({
  useOrigin: KoalaUseOriginLabelSchema.optional(),
  path: z.string(),
  folder: z.string(),
  agentName: z.string(),
  title: z.string(),
  description: z.string(),
  saidBy: z.string().nullable(),
  saidAt: z.string().nullable(),
  updatedAt: z.string(),
  revision: z.string(),
  links: z.array(z.string()),
  color: z.string(),
});
export type MemorySheet = z.infer<typeof MemorySheetSchema>;
export const MemorySheetDocumentSchema = MemorySheetSchema.extend({
  content: z.string(),
  body: z.string(),
});
export type MemorySheetDocument = z.infer<typeof MemorySheetDocumentSchema>;
const path = z
  .string()
  .min(1)
  .max(1024)
  .refine((value) => value.split("/").length <= 8);
export const memorySheetsContract = {
  status: oc.output(z.object({ enabled: z.literal(true) })),
  list: oc
    .input(z.object({ query: z.string().max(256).optional() }))
    .output(
      z.object({ sheets: z.array(MemorySheetSchema), skipped: z.number().int().nonnegative() }),
    ),
  read: oc.input(z.object({ path })).output(MemorySheetDocumentSchema),
  write: oc
    .input(
      z.object({
        path,
        content: z.string().max(MEMORY_SHEET_MAX_BYTES),
        expectedRevision: z.string().min(1).nullable(),
      }),
    )
    .output(MemorySheetDocumentSchema),
};
