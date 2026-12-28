import { pilotRunHasRestrictedData } from "@secondfire/secondfire/data-levels";
import { pilotEnabled } from "@secondfire/secondfire/runtime";
import type { RunContext } from "../assembly/run-context.js";

export const RESERVED_EMAIL_ERROR =
  "This chat holds Reserved material, which stays inside the company. Don't send it by email.";

/** Whether the run's chat is Reserved, by the same rule as export and Pages. */
export async function reservedEmailSource(ctx: Pick<RunContext, "deps" | "runId" | "thread">) {
  if (!pilotEnabled()) return false;
  return pilotRunHasRestrictedData(ctx.deps.prisma, { runId: ctx.runId, threadId: ctx.thread.id });
}
