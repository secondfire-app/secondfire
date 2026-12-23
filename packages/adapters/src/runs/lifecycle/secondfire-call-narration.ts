import type { RunContext } from "../assembly/run-context.js";

/** Steps that look nothing up. What the bot wrote before one of them is still its answer. */
const CHECKS_NOTHING = new Set([
  "end_call",
  "remember",
  "save_memory",
  "forget_memory",
  "update_preferences",
  "scratchpad_add",
  "scratchpad_update",
  "scratchpad_remove",
]);

/**
 * On a live call the bot is heard once, with what it knows after its last check. Text written
 * before a check can be wrong ("I see nothing on Friday"), so it reaches neither the voice nor
 * the chat, not even while the bot types. It comes back only when nothing follows the check.
 */
export function holdsCallNarration(ctx: Pick<RunContext, "source">) {
  return ctx.source.voiceCall && !ctx.source.callEndRun;
}

export function keepsCallAnswer(ctx: Pick<RunContext, "source">, step?: string) {
  return holdsCallNarration(ctx) && step !== undefined && CHECKS_NOTHING.has(step);
}
