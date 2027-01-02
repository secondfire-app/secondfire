import type { MessageBlock, SecondfireGate } from "@secondfire/contracts";
import {
  approvalCardExpires,
  displayName,
  isSecondfirePilot,
  unattendedApprovalExpireAfterMs,
} from "@secondfire/core";
import { freefallAccess, organizationPolicyForSpace } from "@secondfire/db";
import type { ApprovalCardOptions } from "../../../approvals/approval-ask.js";
import { approvalActionName, buildApprovalAskBlock } from "../../../approvals/approval-ask.js";
import type { RunContext } from "../../assembly/run-context.js";
import { notifyRun } from "../../lifecycle/run-notifications.js";
import { proposalNotice } from "../../lifecycle/secondfire-proposal-notice.js";
import { warnOfEarlierActions } from "../interrupted-actions/secondfire-interrupted-actions.js";
import type { ToolCall } from "../run-tool-gate.js";
import { freefallExpiryMs } from "../secondfire-freefall-gate.js";
import { completeCard } from "./complete-card.js";
import { waitNote, withWaitNote } from "./mandatory-actions.js";

const MINUTE = 60_000;

/**
 * When the card ends, decided once: the card, the job that closes it, its notification and its
 * answer all use this time. A whole minute, because that is what the card can show.
 */
export function cardDeadline(ctx: RunContext, card: ApprovalCardOptions): number | undefined {
  const proposal = freefallExpiryMs(card.freefallProposal);
  if (proposal !== undefined) return Date.now() + proposal;
  if (!isSecondfirePilot() || !approvalCardExpires(ctx.run.trigger)) return;
  return Math.ceil((Date.now() + unattendedApprovalExpireAfterMs()) / MINUTE) * MINUTE;
}

export async function approvalBlock(
  ctx: RunContext,
  call: ToolCall,
  card: ApprovalCardOptions,
  /** What the card shows of the call, with a computer's name in place of its id. */
  shown: ToolCall["args"],
  expiresAt?: number,
) {
  const { name, args, applied } = call;
  await freefallAccess.rememberPilotConfirmation(ctx.deps.prisma, ctx.run, applied!.effect.id);
  const allowPermanentApprovals =
    (!card.onceOnly || card.freefallAllowAlways) &&
    (await organizationPolicyForSpace(ctx.deps.prisma, ctx.run.spaceId)).allowPermanentApprovals;
  const options = {
    ...card,
    freefallAllowAlways: card.freefallAllowAlways && allowPermanentApprovals,
    onceOnly: card.onceOnly || !allowPermanentApprovals,
  };
  const complete = await mandatoryBlock(ctx, call, options);
  const note = await waitNote(ctx, card.mandatoryActions, expiresAt);
  return warnOfEarlierActions(
    ctx,
    applied!.effect.kind,
    withWaitNote(
      note,
      stamped(
        card,
        complete?.block ??
          buildApprovalAskBlock(
            applied!.effect.id,
            name,
            name === "update_bot" && "previousInstructions" in args
              ? { ...args, botId: ctx.bot.id }
              : shown,
            ctx.secrets,
            options,
          ),
        { expiresAt, fingerprints: complete?.fingerprints, holds: complete?.holds },
      ),
    ),
  );
}

async function mandatoryBlock(ctx: RunContext, call: ToolCall, options: ApprovalCardOptions) {
  if (!options.mandatoryActions?.length) return;
  const complete = await completeCard(ctx, call.applied!.effect.id, call, options);
  if ("problem" in complete) throw new Error(`This card cannot be shown: ${complete.problem}`);
  return complete;
}

/**
 * Tells the apps to show a mandatory card whole, and the server until when an answer counts. A card
 * without the stamp comes from an older version, which could offer a permanent yes to anything.
 */
function stamped(
  card: ApprovalCardOptions,
  block: MessageBlock,
  known: Omit<SecondfireGate, "mandatory">,
): MessageBlock {
  if (!isSecondfirePilot() || block.kind !== "ask") return block;
  const mandatory = Boolean(card.mandatoryActions?.length);
  return {
    ...block,
    // Without a format the apps fold what follows the first line of a card about a site.
    ...(mandatory && block.site && block.detail && !block.detailFormat
      ? { detailFormat: "text" as const }
      : {}),
    secondfireGate: {
      ...(mandatory ? { mandatory: true as const } : {}),
      ...Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined)),
    },
  };
}

export async function notifyApproval(
  ctx: RunContext,
  call: ToolCall,
  card: ApprovalCardOptions,
  messageId?: string,
  expiresAt?: number,
) {
  const { deps, run, bot, thread } = ctx;
  const { name, args } = call;
  if (card.freefallProposal)
    await notifyRun(deps, run, proposalNotice(bot.id, thread.id, messageId), {
      privateProposal: true,
    });
  else
    await notifyRun(deps, run, {
      webMessageId: messageId, // SECONDFIRE: web-push
      kind: "help",
      title: `${displayName(bot.name, "Bot")} needs approval`,
      // Only the action, with no verb: the card's title can name a recipient or subject, and a call
      // can decline rather than allow, so both stay on the card.
      body:
        (await waitNote(ctx, card.mandatoryActions, expiresAt)) ??
        approvalActionName(name, args, card.batch, ctx.secrets),
      botId: bot.id,
      threadId: thread.id,
    });
}
