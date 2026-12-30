import { oc } from "@orpc/contract";
import * as z from "zod";

const contact = z.object({
  number: z.string().max(48),
  name: z.string().trim().max(120).nullable(),
});
const row = { name: z.string().nullable(), display: z.string(), date: z.string() };
const shown = { origin: z.enum(["caller", "manual"]), version: z.uuid() };
export const blockedNumberRpc = {
  blockAccess: oc.output(z.boolean()),
  blockedNumbers: oc.output(
    z
      .object({
        manage: z.boolean(),
        spaceName: z.string(),
        rows: z.array(contact.extend({ ...shown, ...row })),
        /** Held back until it is known whether they asked not to be called again. */
        checks: z.array(contact.extend({ version: z.uuid(), ...row })).optional(),
      })
      .nullable(),
  ),
  changeBlock: oc
    .input(
      z.discriminatedUnion("action", [
        contact.extend({ action: z.literal("add") }),
        z.object({ action: z.literal("remove"), number: z.string().max(48), ...shown }),
        z.object({
          action: z.enum(["confirm", "release"]),
          number: z.string().max(48),
          version: z.uuid(),
        }),
      ]),
    )
    .output(z.enum(["changed", "unchanged", "invalid", "duplicate", "prefix"])),
  /** The user's own phone number purchase that nobody could settle, with what to look for. */
  numberPurchase: oc.output(
    z.object({ id: z.uuid(), name: z.string(), date: z.string() }).nullable(),
  ),
  declareNumberAbsent: oc
    .input(z.object({ id: z.uuid() }))
    .output(z.enum(["closed", "found", "unavailable", "unchanged"])),
};
