import * as z from "zod";
import { IsoDate } from "../ids.js";

/** Only Home asks for these. An absent value leaves the old point-in-time display intact. */
export const HomeActivity = z.object({
  startedAt: IsoDate.optional(),
  computer: z.boolean(),
  progress: z
    .object({
      unit: z.literal("rows"),
      done: z.int().positive(),
      total: z.int().positive(),
      expiresAt: IsoDate,
    })
    .optional(),
});
