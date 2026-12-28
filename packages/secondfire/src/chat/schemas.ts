import * as z from "zod";

export const resourceId = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => !value.includes("\u0000"));
export const title = resourceId.trim().min(1);
export const uuid = z.uuid();
export const textBody = z
  .string()
  .trim()
  .min(1)
  .max(8000)
  .refine((value) => !value.includes("\u0000"));
