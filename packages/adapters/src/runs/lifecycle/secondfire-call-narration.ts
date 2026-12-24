import type { ReplyState, RunContext } from "../assembly/run-context.js";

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
 * before a check can be wrong ("I see nothing on Friday"), so it is held until no check can
 * follow it. It comes back only when nothing follows the check.
 */
export function holdsCallNarration(ctx: Pick<RunContext, "source">) {
  return ctx.source.voiceCall && !ctx.source.callEndRun;
}

export function keepsCallAnswer(ctx: Pick<RunContext, "source">, step?: string) {
  return holdsCallNarration(ctx) && step !== undefined && CHECKS_NOTHING.has(step);
}

/**
 * How far the answer released to the caller has come: `writing` while a model that declared it
 * final still writes it, `complete` once the turn ended and nothing follows.
 */
export type CallAnswer = "writing" | "complete";

type CallReply = Pick<RunContext, "source"> & {
  state: {
    reply: Pick<
      ReplyState,
      "callAnswer" | "callAnswerAt" | "explicitNoResponse" | "hasStreamedText"
    >;
  };
};

/** Remembers when the words of the answer could first be said, for the times of the turn. */
function release(reply: CallReply["state"]["reply"], answer: CallAnswer | undefined) {
  if (!answer) reply.callAnswerAt = undefined;
  else if (!reply.callAnswer) reply.callAnswerAt = Date.now();
  reply.callAnswer = answer;
}

/** Text of a live call that a later check could still prove wrong stays out of the stream. */
export function holdsCallText(ctx: CallReply) {
  return holdsCallNarration(ctx) && !ctx.state.reply.callAnswer;
}

/** The mark an app needs to say this text at once. Without it, it waits for the reply. */
export function callAnswerMark(ctx: CallReply) {
  const answer = ctx.state.reply.callAnswer;
  return answer ? { shown: true as const, answer } : {};
}

/** Only text the model declares final is released while it writes; anything after is held again. */
export function noteCallText(ctx: CallReply, final?: boolean) {
  if (holdsCallNarration(ctx)) release(ctx.state.reply, final ? "writing" : undefined);
}

/** The turn ended with an answer, so it is said now: saving the reply can take seconds. */
export function completeCallAnswer(ctx: CallReply) {
  const { reply } = ctx.state;
  if (holdsCallNarration(ctx) && !reply.explicitNoResponse) release(reply, "complete");
}

/** The app is told that streamed text is whole, so it says the last sentence as well. */
export function endsCallAnswer(ctx: CallReply) {
  const { reply } = ctx.state;
  return reply.callAnswer === "complete" && reply.hasStreamedText;
}

/** A check followed text already released: the app stops saying it. Read before the reply resets. */
export function withdrawsCallAnswer(ctx: CallReply) {
  const { reply } = ctx.state;
  const withdraws = reply.callAnswer !== undefined && reply.hasStreamedText;
  if (holdsCallNarration(ctx)) release(reply, undefined);
  return withdraws;
}
