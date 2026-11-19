import { getKoalaOutcome, markKoalaOutcomeDelivered } from "@rakazo/db";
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
export type KoalaOnceResult<T> = { effectId: string } & (
  | { status: "done"; result: T }
  | { status: "already"; result: unknown }
  | { status: "uncertain"; result: unknown }
  | { status: "waiting" }
  | { status: "denied"; result: unknown }
);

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
  const effectId = recorded.effect.id;
  let from: "approved" | "intended" = "intended";
  if (recorded.duplicate) {
    const gate = resolveDuplicateEffectGate(recorded.effect, action.kind);
    if (gate.action === "return")
      return recorded.effect.status === "completed"
        ? { effectId, status: "already", result: gate.result }
        : recorded.effect.status === "denied"
          ? { effectId, status: "denied", result: gate.result }
          : { effectId, status: "uncertain", result: gate.result };
    if (gate.action === "uncertain")
      return {
        effectId,
        status: "uncertain",
        result: await settleUncertainEffect(deps.prisma, recorded.effect.id, action.kind),
      };
    if (gate.action === "paused") return { effectId, status: "waiting" };
    from = "approved";
  }
  if (!(await claimEffect(deps as ExecutorDeps, run.id, recorded.effect.id, from))) {
    // Another attempt took it first: it is that attempt's to finish.
    throw uncertainEffectError(action.kind);
  }
  const result = await send();
  await completeEffect(deps as ExecutorDeps, recorded.effect.id, "executing", result);
  return { effectId, status: "done", result };
}

/**
 * Koala fork, memoria fase 5 blocco E: a document goes to a client only once a person approved
 * that exact file by name, and only once. Its delivery is one action of the action log.
 */
export async function koalaDeliverClientDocument<T>(
  deps: Pick<ExecutorDeps, "prisma" | "events">,
  scope: { spaceId: string; userId: string },
  run: { id: string; spaceId: string; threadId: string; botId: string },
  outcomeId: string,
  delivery: { kind: string; request: Record<string, unknown> },
  send: () => Promise<T>,
): Promise<KoalaOnceResult<T> | { status: "not_approved" } | { status: "changed" }> {
  const outcome = await getKoalaOutcome(deps.prisma, scope, outcomeId);
  if (outcome.status !== "approved" && outcome.status !== "delivered")
    return { status: "not_approved" };
  // The file must still be the one the person approved, before anything is sent.
  const [file] = await deps.prisma.$queryRaw<Array<{ hash: string }>>`
    SELECT hash FROM artifacts WHERE id = ${outcome.artifactId}`;
  if (file?.hash !== outcome.artifactHash) return { status: "changed" };
  const done = await koalaRunOnce(
    deps,
    run,
    {
      kind: delivery.kind,
      idempotencyKey: `koala-outcome:${outcome.id}`,
      request: {
        ...delivery.request,
        koalaOutcomeId: outcome.id,
        artifactHash: outcome.artifactHash,
      },
    },
    send,
  );
  if ((done.status === "done" || done.status === "already") && outcome.status === "approved")
    await markKoalaOutcomeDelivered(deps.prisma, scope, outcome.id, done.effectId);
  return done;
}
