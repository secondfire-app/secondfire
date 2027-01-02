import { oc } from "@orpc/contract";
import { z } from "zod";
import { TimeZoneSchema } from "../account/preferences.js";
import { Id, IsoDate } from "../ids.js";

const Cursor = z.object({ completedAt: IsoDate, runId: Id });
export type HomeResultCursor = z.infer<typeof Cursor>;
export const HomeResultSchema = Cursor.extend({
  botId: Id,
  threadId: Id,
  groupId: Id.nullable(),
  messageId: Id.optional(),
  startedAt: IsoDate.optional(),
  label: z.string(),
  automated: z.boolean(),
});
export type HomeResult = z.infer<typeof HomeResultSchema>;

const Query = z.object({
  timezone: TimeZoneSchema,
  before: Cursor.optional(),
  automations: z.enum(["thisWeek", "lastWeek"]).optional(),
});
export type HomeResultsQuery = z.infer<typeof Query>;

const Page = z.object({
  day: z.iso.date(),
  items: z.array(HomeResultSchema),
  before: Cursor.optional(),
  // Older pages only add rows. The first page carries counts for the whole interval.
  totals: z
    .object({
      today: z.number().int().nonnegative(),
      // Last Monday through Sunday, then this Monday through Sunday.
      automations: z.array(z.number().int().nonnegative()).length(14),
    })
    .optional(),
});
export type HomeResults = z.infer<typeof Page>;

export const homeResults = oc.input(Query).output(Page.nullable());
