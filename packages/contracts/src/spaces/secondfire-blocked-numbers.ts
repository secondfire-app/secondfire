import { oc } from "@orpc/contract";
import * as z from "zod";

const contact = z.object({
  number: z.string().max(48),
  name: z.string().trim().max(120).nullable(),
});
const origin = z.enum(["caller", "manual"]);
export const blockedNumberRpc = {
  blockAccess: oc.output(z.boolean()),
  blockedNumbers: oc.output(
    z
      .object({
        manage: z.boolean(),
        rows: z.array(contact.extend({ name: z.string().nullable(), origin, date: z.string() })),
      })
      .nullable(),
  ),
  changeBlock: oc
    .input(
      z.discriminatedUnion("action", [
        contact.extend({ action: z.literal("add") }),
        z.object({ action: z.literal("remove"), number: z.string().max(48), origin }),
      ]),
    )
    .output(z.enum(["changed", "unchanged", "invalid"])),
};
