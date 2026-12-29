import type { HeldLease } from "@secondfire/db";
import { assertLeaseHeld, runAsSystem, THREAD_LOCK_TRANSACTION_OPTIONS } from "@secondfire/db";
import { changePhoneCallCard } from "../phone-call-cards.js";
import type { PhoneCallServiceDeps } from "../phone-call-service.js";
import { notifyCallCard } from "./secondfire-home-calls.js";

export const NO_PENDING_HANGUP = { endReason: null, userHangupPending: false } as const;

/** Notify the thread and the caller only after the change to the call and its card commits. */
export async function transitionCall(
  deps: Pick<PhoneCallServiceDeps, "events" | "prisma">,
  call: { id: string; threadId: string },
  from: "dialing" | "connected" | "on_hold",
  status: "connected" | "on_hold",
  source: Date | HeldLease,
) {
  const card = await runAsSystem("update a call's status", () =>
    deps.prisma.$transaction(async (tx) => {
      // Match finish and thread deletion: lock the thread before updating the call.
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${call.threadId} FOR UPDATE`;
      const [moved] = await tx.phoneCall.updateManyAndReturn({
        select: { spaceId: true, userId: true, threadId: true },
        where: {
          id: call.id,
          threadId: call.threadId,
          status: from === "dialing" ? from : { in: [from, status] },
          ...NO_PENDING_HANGUP,
        },
        data: { status, connectedAt: source instanceof Date ? source : undefined },
      });
      if (!moved) return false as const;
      if (!(source instanceof Date)) await assertLeaseHeld(tx, source);
      const changed = await changePhoneCallCard(tx, call, (block) =>
        block.status === status ? null : { ...block, status },
      );
      return changed && { ...changed, ...moved };
    }, THREAD_LOCK_TRANSACTION_OPTIONS),
  );
  if (card) void notifyCallCard(deps.events, card, card.seq);
  return card !== false;
}
