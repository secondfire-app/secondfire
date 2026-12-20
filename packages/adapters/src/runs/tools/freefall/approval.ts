import { organizationPolicyForSpace } from "@rakazo/db";
import type { ApprovalCardOptions } from "../../../approvals/approval-ask.js";
import { buildApprovalAskBlock } from "../../../approvals/approval-ask.js";
import { scheduleApprovalExpiry } from "../../../approvals/approval-expiry.js";
import { scheduleRunSecretsExpiry } from "../../../secrets/run-secrets-expiry.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { ToolCall } from "../run-tool-gate.js";
import * as freefallGate from "../secondfire-freefall-gate.js";

// Use the same pause and expiry transaction for every approval. Only a managed
// proposal needs its exact existing tab to survive the pause.
export async function pauseForCard(ctx: RunContext, call: ToolCall, card: ApprovalCardOptions) {
  const { deps, run, runId, bot } = ctx;
  const { name, args, applied } = call;
  const paused = await deps.events.pauseRunForInput({
    spaceId: run.spaceId,
    threadId: run.threadId,
    botId: run.botId,
    runId,
    attemptId: ctx.attempt.id,
    leaseOwner: ctx.workerId,
    leaseFence: ctx.fence,
    onPaused: async (tx) => {
      await scheduleRunSecretsExpiry(deps.jobs, runId)(tx);
      await scheduleApprovalExpiry(deps.jobs, tx, {
        trigger: run.trigger,
        runId,
        effectId: applied!.effect.id,
        expireAfterMs: freefallGate.freefallExpiryMs(card.freefallProposal, card.freefallCard), // SECONDFIRE: freefall-engine
      });
    },
    blocks: [
      buildApprovalAskBlock(
        applied!.effect.id,
        name,
        name === "update_bot" && "previousInstructions" in args ? { ...args, botId: bot.id } : args,
        ctx.secrets,
        {
          ...card,
          ...(await freefallGate.freefallCardPolicy(ctx, card.freefallAllowAlways)), // SECONDFIRE: command-lab
          onceOnly:
            card.onceOnly ||
            !(await organizationPolicyForSpace(deps.prisma, run.spaceId)).allowPermanentApprovals,
        },
      ),
    ],
  });
  // pauseRunForInput returning false after a successful renew means the run row no
  // longer matches this worker. Exiting via pauseForApproval() would leave the run
  // stuck in "running" with no ask card — fail instead so the user can retry.
  if (!paused) {
    throw new Error("Could not pause this run for approval; try sending again.");
  }
  // SECONDFIRE: freefall-engine
  if (card.freefallCard?.engine && ctx.state.computerUse.screenRelease)
    ctx.state.computerUse.screenRelease.keepWarm = true;
  return paused;
}
