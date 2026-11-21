import { oc } from "@orpc/contract";
import * as z from "zod";

/**
 * Koala fork, «Consenti sempre la lettura dei siti web» (21/11/2026): the space switch in
 * Settings → Approvals. Every full person of the company reads it; only the owner and the company
 * administrators change it.
 */
export const KoalaWebReadingSchema = z.object({
  readAllSites: z.boolean(),
  /** Owner or company administrator: may change it. */
  canManage: z.boolean(),
});
export type KoalaWebReadingDto = z.infer<typeof KoalaWebReadingSchema>;

export const koalaWebReadingContract = {
  get: oc.output(KoalaWebReadingSchema),
  set: oc.input(z.object({ readAllSites: z.boolean() })).output(KoalaWebReadingSchema),
};
