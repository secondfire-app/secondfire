import { createHmac } from "node:crypto";
import type { HeldLease, Prisma, PrismaClient } from "@secondfire/db";
import {
  assertLeaseHeld,
  contentEncryptionOf,
  encryptText,
  recordAuditEventInTransaction,
  runAsSystem,
} from "@secondfire/db";
import { advisoryLock } from "../../locks/advisory-lock.js";
import { updatePhoneCallCard } from "../phone-call-cards.js";
import { mediaPending } from "../phone-call-recovery.js";
import type { Slot, State } from "./plan.js";
import { callbackOutcome, PlanState } from "./plan.js";

export async function destination(prisma: unknown, spaceId: string, to: string) {
  const ring = contentEncryptionOf(prisma)?.ring;
  if (!ring) throw new Error("Space encryption is required for phone calls");
  // The original Space key travels with the Space and survives data-key rotation.
  const key = (await ring.all(spaceId))[0] ?? (await ring.current(spaceId));
  return createHmac("sha256", key.key)
    .update(JSON.stringify(["phone-block", spaceId, to]))
    .digest("hex");
}
export async function blockedCall(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  spaceId: string,
  to: string,
  prisma: unknown = tx,
) {
  const token = await destination(prisma, spaceId, to);
  const [found] = await tx.$queryRaw<{ blocked: boolean; unchecked: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM phone_callback_blocks
        WHERE "spaceId"=${spaceId} AND destination=${token}) AS blocked,
      EXISTS (SELECT 1 FROM phone_callback_checks
        WHERE "spaceId"=${spaceId} AND destination=${token}) AS unchecked`;
  if (found?.blocked) return { error: "This number is blocked in this Space." };
  if (found?.unchecked)
    return {
      error:
        "This number cannot be called for now. What was said on a call with it may be a request not to be called again, and that has not been checked yet. Try again once that call is over, or later. If it stays so, whoever manages the Space can decide under Blocked numbers in Space settings.",
    };
  return undefined;
}

export async function withoutClaims(prisma: PrismaClient, key: string, slots: Slot[]) {
  if (!slots.length) return [];
  const rows = await runAsSystem(
    "exclude pending appointments",
    () =>
      prisma.$queryRaw<
        { starts: Date; ends: Date }[]
      >`SELECT starts,ends FROM phone_callback_claims WHERE calendar_key=${key} AND ends>${new Date(slots[0]!.start)} AND starts<${new Date(slots.at(-1)!.end)} AND (confirmed_at IS NULL OR confirmed_at>now()-interval '2 minutes')`,
  );
  return slots.filter(
    (slot) =>
      !rows.some(
        (r) =>
          r.starts.getTime() < Date.parse(slot.end) && r.ends.getTime() > Date.parse(slot.start),
      ),
  );
}

export async function unblockNumber(
  prisma: PrismaClient,
  spaceId: string,
  number: string,
  userId: string,
  shown?: { origin: "manual" | "caller"; version: string },
) {
  if (!/^\+[1-9]\d{6,14}$/.test(number)) return false;
  const token = await destination(prisma, spaceId, number);
  return prisma.$transaction(async (tx) => {
    const [removed] = await tx.$queryRaw<
      { origin: string }[]
    >`DELETE FROM phone_callback_blocks WHERE "spaceId"=${spaceId} AND destination=${token} AND (${!shown} OR (origin=${shown?.origin ?? null} AND version=${shown?.version ?? null}::uuid)) RETURNING origin`;
    if (!removed) return false;
    await recordAuditEventInTransaction(tx, {
      action: "phone.unblocked",
      metadata: { origin: removed.origin },
      actor: { type: "user", id: userId },
      spaceId,
    });
    return true;
  });
}

export type Change =
  | {
      kind:
        | "check_booking"
        | "change_requested"
        | "human"
        | "stop"
        | "doubt"
        | "unchecked"
        | "checked";
    }
  | { kind: "answer"; index: number; value: State["answers"][number] }
  | { kind: "claim" | "booked" | "withdrawn"; slot: Slot };

/** The person at this number asked not to be called again. Takes the place of a manual block. */
export async function blockForCaller(
  prisma: PrismaClient,
  tx: Prisma.TransactionClient,
  call: { spaceId: string; userId: string; toNumber: string; toLabel: string },
  actorId: string,
) {
  const { spaceId } = call;
  const token = await destination(prisma, spaceId, call.toNumber);
  const key = await contentEncryptionOf(prisma)!.ring.current(spaceId);
  const details = encryptText(
    key,
    { table: "phone_callback_blocks", column: "details", owner: spaceId, rowId: token },
    JSON.stringify({ number: call.toNumber, name: call.toLabel || null }),
  );
  const changed =
    await tx.$executeRaw`INSERT INTO phone_callback_blocks("spaceId",destination,details,origin,"callUserId") VALUES (${spaceId},${token},${details},'caller',${call.userId}) ON CONFLICT ("spaceId",destination) DO UPDATE SET version=excluded.version,"callUserId"=excluded."callUserId",origin=excluded.origin,details=excluded.details,created_at=now() WHERE phone_callback_blocks.origin='manual'`;
  if (changed)
    await recordAuditEventInTransaction(tx, {
      action: "phone.blocked",
      actor: { type: "user", id: actorId },
      spaceId,
      metadata: { origin: "caller" },
    });
}

/** `numbersChanged` runs once a number was blocked, or is free to be called again. */
export function callbackStore(
  prisma: PrismaClient,
  id: string,
  lease: HeldLease | "ended",
  numbersChanged?: () => Promise<unknown>,
) {
  return async (change: Change) => {
    let numbers = false;
    const saved = await runAsSystem("save a callback decision", () =>
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM phone_calls WHERE id=${id} FOR UPDATE`;
        if (lease !== "ended") await assertLeaseHeld(tx, lease);
        const call = await tx.phoneCall.findUniqueOrThrow({
          where: { id },
          select: {
            spaceId: true,
            userId: true,
            toNumber: true,
            toLabel: true,
            user: { select: { locale: true } },
            facts: true,
            status: true,
            endReason: true,
            userHangupPending: true,
            wakePending: true,
          },
        });
        if (
          lease === "ended" &&
          (call.status !== "ended" || !["stop", "unchecked", "checked"].includes(change.kind))
        )
          return false;
        if (change.kind === "checked" || change.kind === "stop") {
          // Without the line, its last words may still be on their way.
          const over = lease !== "ended" || !(call.wakePending || (await mediaPending(tx, id)));
          if (change.kind === "checked" && !over) return false;
          const lifted = await tx.$executeRaw`
            DELETE FROM phone_callback_checks WHERE call_id=${id}`;
          numbers = change.kind === "stop" || lifted > 0;
        }
        const state = PlanState.parse(
          Array.isArray(call.facts)
            ? {
                facts: call.facts,
                plan: { fields: [], italian: call.user.locale?.split("-")[0] === "it" },
                answers: [],
                human: false,
                optedOut: false,
              }
            : call.facts,
        );
        switch (change.kind) {
          case "unchecked":
            state.unchecked = true;
            break;
          case "checked":
            if (!state.unchecked) return true;
            delete state.unchecked;
            break;
          case "stop": {
            await blockForCaller(prisma, tx, call, call.userId);
            state.optedOut = true;
            break;
          }
          case "check_booking":
            if (!state.booking) return false;
            state.booking.needsReview = true;
            break;
          case "change_requested":
            if (state.booking?.status !== "booked") return false;
            state.booking.changeRequested = true;
            state.human = true;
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
          WHERE NOT EXISTS (SELECT 1 FROM phone_callback_claims WHERE calendar_key=${key} AND ends>${start} AND starts<${end} AND (confirmed_at IS NULL OR confirmed_at>now()-interval '2 minutes')) ON CONFLICT DO NOTHING`;
            if (!count) return false;
            state.booking = { start: change.slot.start, status: "uncertain" };
            break;
          }
          case "withdrawn":
            if (state.booking?.start !== change.slot.start || state.booking.status !== "uncertain")
              return false;
            await tx.$executeRaw`DELETE FROM phone_callback_claims WHERE call_id=${id} AND confirmed_at IS NULL`;
            delete state.booking;
            state.doubts = 2;
            break;
          case "booked":
            if (state.booking?.start !== change.slot.start) return false;
            await tx.$executeRaw`UPDATE phone_callback_claims SET confirmed_at=now() WHERE call_id=${id}`;
            state.booking.status = "booked";
            break;
        }
        await tx.phoneCall.update({ where: { id }, data: { facts: state } });
        return true;
      }),
    );
    if (saved && numbers) await numbersChanged?.();
    return saved;
  };
}

export async function refreshOutcome(
  deps: Parameters<typeof updatePhoneCallCard>[0],
  call: { id: string; threadId: string },
) {
  const row = await runAsSystem("read final callback result", () =>
    deps.prisma.phoneCall.findUnique({
      where: { id: call.id },
      select: { status: true, facts: true, outcome: true },
    }),
  );
  if (row?.status !== "ended") return;
  const report = callbackOutcome(row.facts);
  if (!report || row.outcome?.startsWith(report)) return;
  const outcome = callbackOutcome(row.facts, row.outcome ?? undefined);
  if (!outcome) return;
  await runAsSystem("complete callback outcome", () =>
    deps.prisma.phoneCall.updateMany({ where: { id: call.id }, data: { outcome } }),
  );
  await updatePhoneCallCard(
    deps,
    call,
    (block) => (block.outcome === outcome ? null : { ...block, outcome }),
    true,
  );
}
