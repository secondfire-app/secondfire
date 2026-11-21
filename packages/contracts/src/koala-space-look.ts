import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

/**
 * Koala fork, koala dell'azienda (21/11/2026), decision of the owner: the company's koala wears
 * the sunglasses always and takes a color of the agents' palette, chosen by the owner or an
 * administrator in the space's settings.
 */
const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
export const koalaSpaceLookContract = {
  /** The koala of every space the person is in, and whether they may change this space's. */
  list: oc.output(
    z.object({
      looks: z.array(z.object({ spaceId: Id, color: Hex })),
      color: Hex,
      canEdit: z.boolean(),
    }),
  ),
  set: oc.input(z.strictObject({ color: Hex })).output(z.object({ color: Hex })),
};
