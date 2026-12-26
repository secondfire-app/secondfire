import { createHash } from "node:crypto";
import type { HeldLease, Prisma, PrismaClient } from "@rakazo/db";
import { assertLeaseHeld, runAsSystem } from "@rakazo/db";
import { advisoryLock } from "../../locks/advisory-lock.js";
import type { Slot, State } from "./plan.js";
import { PlanState } from "./plan.js";

function destination(userId: string, to: string) {
  return createHash("sha256")
    .update(JSON.stringify([userId, to]))
    .digest("hex");
}
export async function blockedCall(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  userId: string,
  to: string,
) {
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM phone_callback_blocks WHERE owner_id=${userId} AND destination=${destination(userId, to)}`;
  return rows.length ? { error: "This number has asked not to be called again." } : undefined;
}

export type Change =
  | { kind: "human" | "stop" | "doubt" }
  | { kind: "answer"; index: number; value: State["answers"][number] }
  | { kind: "claim" | "booked"; slot: Slot };

export function callbackStore(prisma: PrismaClient, id: string, lease: HeldLease) {
  return (change: Change) =>
    runAsSystem("save a callback decision", () =>
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM phone_calls WHERE id=${id} FOR UPDATE`;
        await assertLeaseHeld(tx, lease);
        const call = await tx.phoneCall.findUniqueOrThrow({
          where: { id },
          select: {
            userId: true,
            toNumber: true,
            facts: true,
            status: true,
            endReason: true,
            userHangupPending: true,
          },
        });
        const state = PlanState.parse(call.facts);
        switch (change.kind) {
          case "stop":
            await tx.$executeRaw`INSERT INTO phone_callback_blocks(owner_id,destination) VALUES (${call.userId},${destination(call.userId, call.toNumber)}) ON CONFLICT DO NOTHING`;
            state.optedOut = true;
            break;
          case "human":
            state.human = true;
            break;
          case "answer":
            state.answers[change.index] = change.value;
            break;
          case "doubt":
            if ((state.doubts ?? 0) >= 2 || state.booking) return false;
            state.doubts = (state.doubts ?? 0) + 1;
            break;
          case "claim": {
            const key = state.plan.binding;
            if (
              !key ||
              (state.doubts ?? 0) >= 2 ||
              state.booking ||
              state.human ||
              state.optedOut ||
              call.status !== "connected" ||
              call.endReason ||
              call.userHangupPending
            )
              return false;
            const start = new Date(change.slot.start),
              end = new Date(change.slot.end);
            await advisoryLock(tx, "phone-callback", key);
            const count =
              await tx.$executeRaw`INSERT INTO phone_callback_claims(call_id,calendar_key,starts,ends)
          SELECT ${id},${key},${start},${end}
          WHERE NOT EXISTS (SELECT 1 FROM phone_callback_claims WHERE calendar_key=${key} AND ends>${start} AND starts<${end}) ON CONFLICT DO NOTHING`;
            if (!count) return false;
            state.booking = { start: change.slot.start, status: "uncertain" };
            break;
          }
          case "booked":
            if (state.booking?.start !== change.slot.start) return false;
            state.booking.status = "booked";
            break;
        }
        await tx.phoneCall.update({ where: { id }, data: { facts: state } });
        return true;
      }),
    );
}
