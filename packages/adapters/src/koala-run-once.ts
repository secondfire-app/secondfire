import { resolveDuplicateEffectGate, settleUncertainEffect } from "./approvals/approval-effect.js";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";
import {
  claimEffect,
  completeEffect,
  recordEffect,
  uncertainEffectError,
} from "./runs/lifecycle/run-effects.js";

/**
 * Koala fork, memoria fase 5 blocco D: an action with effects outside (an email, a message, a
 * file, a payment) runs at most once, whatever happens to the work around it: a pause, an error,
 * a restart. Its idempotency key is recorded with the action log (external_effects) before it
 * runs; a second attempt finds it and never sends again. An attempt that stopped while sending
 * is left uncertain rather than repeated.
 */
export type KoalaOnceResult<T> =
  | { status: "done"; result: T }
  | { status: "already"; result: unknown }
  | { status: "uncertain"; result: unknown }
  | { status: "waiting" }
  | { status: "denied"; result: unknown };

export async function koalaRunOnce<T>(
  deps: Pick<ExecutorDeps, "prisma" | "events">,
  run: { id: string; spaceId: string; threadId: string; botId: string },
  action: { kind: string; idempotencyKey: string; request: unknown },
  send: () => Promise<T>,
): Promise<KoalaOnceResult<T>> {
  const recorded = await recordEffect(
    deps as ExecutorDeps,
    run,
    action.kind,
    action.idempotencyKey,
    action.request,
  );
  let from: "approved" | "intended" = "intended";
  if (recorded.duplicate) {
    const gate = resolveDuplicateEffectGate(recorded.effect, action.kind);
    if (gate.action === "return")
      return recorded.effect.status === "completed"
        ? { status: "already", result: gate.result }
        : recorded.effect.status === "denied"
          ? { status: "denied", result: gate.result }
          : { status: "uncertain", result: gate.result };
    if (gate.action === "uncertain")
      return {
        status: "uncertain",
        result: await settleUncertainEffect(deps.prisma, recorded.effect.id, action.kind),
      };
    if (gate.action === "paused") return { status: "waiting" };
    from = "approved";
  }
  if (!(await claimEffect(deps as ExecutorDeps, run.id, recorded.effect.id, from))) {
    // Another attempt took it first: it is that attempt's to finish.
    throw uncertainEffectError(action.kind);
  }
  const result = await send();
  await completeEffect(deps as ExecutorDeps, recorded.effect.id, "executing", result);
  return { status: "done", result };
}
