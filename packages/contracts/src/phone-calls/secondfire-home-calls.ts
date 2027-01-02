import { oc } from "@orpc/contract";
import { z } from "zod";
import { Id, IsoDate } from "../ids.js";

const Cursor = z.object({ callId: z.uuid(), createdAt: IsoDate });
export type HomeCallCursor = z.infer<typeof Cursor>;

// Home can open the same card the person already has. It needs no number, transcript or answers.
const Call = Cursor.extend({
  botId: Id,
  threadId: Id,
  runId: Id,
  messageId: Id,
  groupId: Id.nullable(),
  label: z.string(),
  goal: z.string(),
  status: z.enum(["dialing", "connected", "on_hold", "busy", "no_answer", "follow_up", "change"]),
  connectedAt: IsoDate.optional(),
  endedAt: IsoDate.optional(),
});
export type HomeCall = z.infer<typeof Call>;
const Page = z.object({ calls: z.array(Call), before: Cursor.optional() });
export type HomeCallPage = z.infer<typeof Page>;
export const homeCalls = {
  homeAvailable: oc.output(z.boolean()),
  home: oc.input(z.object({ before: Cursor.optional() })).output(Page.nullable()),
  finishFollowUp: oc.input(z.object({ callId: z.uuid() })).output(z.boolean()),
};
