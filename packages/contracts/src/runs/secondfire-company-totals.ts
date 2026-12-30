import { oc } from "@orpc/contract";
import { z } from "zod";
import { TimeZoneSchema } from "../account/preferences.js";
import { Id } from "../ids.js";

const count = z.number().int().nonnegative();
const cursor = z.object({ spaceId: Id, scope: Id });
const query = z.object({ timezone: TimeZoneSchema, cursor: cursor.optional() });
const totals = z.object({
  spaceId: Id,
  name: z.string(),
  people: count,
  bots: count,
  working: count,
  today: count,
  automations: z.array(count).length(14),
});
const page = z.object({
  day: z.iso.date(),
  // Only the first page counts people once across the whole company.
  people: count.optional(),
  spaces: z.array(totals),
  next: cursor.optional(),
});
export type CompanyTotalsQuery = z.infer<typeof query>;
export type CompanyTotalsPage = z.infer<typeof page>;
export type SpaceTotals = z.infer<typeof totals>;

export const companyTotals = oc.input(query).output(page.nullable());
