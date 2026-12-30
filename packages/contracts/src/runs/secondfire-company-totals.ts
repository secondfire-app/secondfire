import { oc } from "@orpc/contract";
import { z } from "zod";
import { TimeZoneSchema } from "../account/preferences.js";
import { Id } from "../ids.js";
import { HomeActivity } from "./secondfire-home.js";
import { HomeResultSchema } from "./secondfire-home-results.js";

const count = z.number().int().nonnegative();
const cursor = z.object({ spaceId: Id, scope: Id });
const query = z.object({
  timezone: TimeZoneSchema,
  cursor: cursor.optional(),
  preview: z.literal(true).optional(),
});

export const COMPANY_PREVIEW_ROWS = 8;
const working = HomeActivity.extend({
  botId: Id,
  threadId: Id,
  groupId: Id.nullable(),
  label: z.string(),
});
const preview = z.object({
  working: z.array(working).max(COMPANY_PREVIEW_ROWS),
  finished: z.array(HomeResultSchema).max(COMPANY_PREVIEW_ROWS),
});
const totals = z.object({
  spaceId: Id,
  name: z.string(),
  people: count,
  bots: count,
  working: count,
  today: count,
  automations: z.array(count).length(14),
  preview: preview.optional(),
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
