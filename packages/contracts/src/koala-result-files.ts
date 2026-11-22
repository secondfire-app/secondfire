import { oc } from "@orpc/contract";
import * as z from "zod";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: «Allega da solo i
 * file dei risultati», the space's switch. On until the owner or an administrator turns it off.
 */
const Setting = z.object({ autoAttach: z.boolean(), canEdit: z.boolean() });
export const koalaResultFilesContract = {
  get: oc.output(Setting),
  set: oc.input(z.strictObject({ autoAttach: z.boolean() })).output(Setting),
};
