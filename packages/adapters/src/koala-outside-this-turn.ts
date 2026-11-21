import { BACKGROUND_HELPER_TRIGGER, HELPER_RESULT_TRIGGER } from "@rakazo/core";
import type { RunContext } from "./runs/assembly/run-context.js";

type OutsideContext = Pick<RunContext, "deps" | "run" | "runId" | "source" | "state" | "trust">;

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the chat had files and web pages
 * in earlier turns, so every later turn began «tainted» and remembering what the owner had just
 * said, or calling Johnny, asked him for a yes each time («Review before remember» three times).
 *
 * For these two the rules on outside content stay, for this turn: a turn someone or something
 * else started (a routine, an email, another agent), a web page, an email or a file read in this
 * turn, a message from outside, or a resumed attempt (it replays its own results). The chat's
 * earlier turns alone no longer count.
 */
export async function koalaOutsideThisTurn(ctx: OutsideContext): Promise<boolean> {
  const { state } = ctx;
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.trigger === BACKGROUND_HELPER_TRIGGER ||
    ctx.run.trigger === HELPER_RESULT_TRIGGER ||
    state.koalaOutsideThisTurn
  )
    return true;
  if (await ctx.trust.receivedOutsideMessage()) {
    state.koalaOutsideThisTurn = true;
    return true;
  }
  // The same check isRunTainted makes, shared through the turn's state.
  state.earlierAttempt ??= ctx.deps.prisma.attempt
    .count({ where: { runId: ctx.runId } })
    .then((count) => count > 1);
  return state.earlierAttempt;
}
