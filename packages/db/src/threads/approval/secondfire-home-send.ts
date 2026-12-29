import { ClientError } from "@secondfire/core";
import type { Prisma } from "../../database/client.js";
import type { AnswerRunInput } from "../thread-ask.js";

export type ApprovalTarget = {
  id: string;
  kind: string;
  request: Prisma.JsonValue;
  batchActions: Prisma.JsonValue;
  homeSendId?: string | null;
};

export interface ApprovalAnswer {
  approvalEffectId?: string;
  /** Ends an approval card nobody answered in time, as a deny the run is told expired. */
  expired?: boolean;
  /** Set only by the release worker. There is no corresponding field on the card-answer RPC. */
  homeRelease?: {
    id: string;
    verify(tx: Prisma.TransactionClient): Promise<boolean>;
  };
}

export function acceptsAnswer(
  tx: Prisma.TransactionClient,
  input: AnswerRunInput,
  target: ApprovalTarget,
) {
  const release = input.homeRelease;
  if (!target.homeSendId) return !release;
  if (input.expired) return input.answer === "deny";
  if (
    input.answer !== "allow" ||
    release?.id !== target.homeSendId ||
    input.approvalEffectId !== target.id
  )
    return false;
  return release.verify(tx);
}

/** Run after claiming the waiting run, but before approving the effect. All three commit together. */
export async function finishHold(
  tx: Prisma.TransactionClient,
  target: ApprovalTarget,
  expired: boolean,
) {
  if (!target.homeSendId) return;
  const state = expired ? "invalid" : "authorized";
  const claimed = await tx.$executeRaw`
    UPDATE secondfire_home_sends SET state = ${state}
    WHERE id = ${target.homeSendId} AND effect_id = ${target.id} AND state = 'held'
      AND (${expired} OR (release_at <= clock_timestamp()
        AND clock_timestamp() < release_at + interval '30 seconds'
        AND EXISTS (
          SELECT 1 FROM external_effects e WHERE e.id=effect_id AND e."homeSendId"=${target.homeSendId}
            AND (e."approvalDeadline" IS NULL OR e."approvalDeadline" > clock_timestamp() AT TIME ZONE 'UTC')
        )))
  `;
  if (!expired && claimed !== 1)
    throw new ClientError("CONFLICT", "The send is no longer waiting.");
  await tx.externalEffect.update({
    where: { id: target.id, homeSendId: target.homeSendId },
    data: { homeSendId: null },
  });
}
