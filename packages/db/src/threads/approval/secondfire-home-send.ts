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

export async function acceptsAnswer(
  tx: Prisma.TransactionClient,
  input: AnswerRunInput,
  target: ApprovalTarget,
) {
  const release = input.homeRelease;
  if (!target.homeSendId) return !release;
  if (input.answer === "deny") return !release;
  if (!release) {
    // An old approval tap can clear a stale hold, but never turn it into a new approval.
    await dropHomeSend(tx, { version: target.homeSendId, approvalEffectId: target.id }, "overdue");
    return false;
  }
  if (
    input.answer !== "allow" ||
    release.id !== target.homeSendId ||
    input.approvalEffectId !== target.id
  )
    return false;
  return release.verify(tx);
}

/** Run after claiming the waiting run, but before approving the effect. All three commit together. */
export async function finishHold(
  tx: Prisma.TransactionClient,
  target: ApprovalTarget,
  input: AnswerRunInput,
) {
  if (!target.homeSendId) return;
  const state = input.expired ? "invalid" : input.answer === "deny" ? "cancelled" : "authorized";
  const claimed = await tx.$executeRaw`
    UPDATE pilot_home_sends SET state = ${state}
    WHERE id = ${target.homeSendId} AND effect_id = ${target.id} AND state = 'held'
      AND (${state !== "authorized"} OR (release_at <= clock_timestamp()
        AND clock_timestamp() < release_at + interval '30 seconds'
        AND EXISTS (
          SELECT 1 FROM external_effects e WHERE e.id=effect_id AND e."homeSendId"=${target.homeSendId}
            AND (e."approvalDeadline" IS NULL OR e."approvalDeadline" > clock_timestamp() AT TIME ZONE 'UTC')
        )))
  `;
  if (claimed !== 1 && state === "authorized")
    throw new ClientError("CONFLICT", "The send is no longer waiting.");
  await tx.externalEffect.update({
    where: { id: target.id, homeSendId: target.homeSendId },
    data: { homeSendId: null },
  });
}

/** Use the start of the caller's transaction. Time spent checking the session must not eat the end of the window. */
export async function dropHomeSend(
  db: Prisma.TransactionClient,
  row: { version: string; approvalEffectId: string },
  reason: "cancelled" | "overdue" | "invalid",
) {
  const updated = await db.$executeRaw`
    UPDATE pilot_home_sends SET state=${reason === "cancelled" ? "cancelled" : "invalid"}
    WHERE id=${row.version} AND effect_id=${row.approvalEffectId} AND state='held' AND (
      ${reason === "invalid"}
      OR (${reason === "cancelled"} AND transaction_timestamp() < release_at)
      OR (${reason === "overdue"} AND clock_timestamp() >= release_at + interval '30 seconds')
    )
  `;
  if (!updated) return false;
  await db.externalEffect.updateMany({
    where: { id: row.approvalEffectId, homeSendId: row.version },
    data: { homeSendId: null, homeSendRevision: { increment: 1 } },
  });
  return true;
}
