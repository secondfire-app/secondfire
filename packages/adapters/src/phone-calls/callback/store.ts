import { createHmac } from "node:crypto";
import type { HeldLease, Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  assertLeaseHeld,
  contentEncryptionOf,
  encryptText,
  recordAuditEventInTransaction,
  runAsSystem,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { advisoryLock } from "../../locks/advisory-lock.js";
import { updatePhoneCallCard } from "../phone-call-cards.js";
import { readPhoneCallLines } from "../phone-call-readers.js";
import type { Slot, State } from "./plan.js";
import { callbackOutcome, PlanState } from "./plan.js";
import type { Reviewer } from "./review.js";
import { suppressionReview } from "./review.js";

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
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM phone_callback_blocks WHERE "spaceId"=${spaceId} AND destination=${token}`;
  return rows.length ? { error: "This number is blocked in this Space." } : undefined;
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
  | { kind: "check_booking" | "change_requested" | "human" | "stop" | "doubt" | "unchecked" }
  | { kind: "answer"; index: number; value: State["answers"][number] }
  | { kind: "claim" | "booked" | "withdrawn"; slot: Slot };

type BlockEvents = Pick<ThreadEvents, "publishSpaceChange">;

export function callbackStore(
  prisma: PrismaClient,
  id: string,
  lease: HeldLease | "ended",
  events: BlockEvents,
) {
  return async (change: Change) => {
    const savedIn = await runAsSystem("save a callback decision", () =>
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
          },
        });
        if (
          lease === "ended" &&
          (call.status !== "ended" || !(change.kind === "stop" || change.kind === "unchecked"))
        )
          return false;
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
          case "stop": {
            const token = await destination(prisma, call.spaceId, call.toNumber);
            const key = await contentEncryptionOf(prisma)!.ring.current(call.spaceId);
            const details = encryptText(
              key,
              {
                table: "phone_callback_blocks",
                column: "details",
                owner: call.spaceId,
                rowId: token,
              },
              JSON.stringify({ number: call.toNumber, name: call.toLabel || null }),
            );
            const changed =
              await tx.$executeRaw`INSERT INTO phone_callback_blocks("spaceId",destination,details,origin,"callUserId") VALUES (${call.spaceId},${token},${details},'caller',${call.userId}) ON CONFLICT ("spaceId",destination) DO UPDATE SET version=excluded.version,"callUserId"=excluded."callUserId",origin=excluded.origin,details=excluded.details,created_at=now() WHERE phone_callback_blocks.origin='manual'`;
            if (changed)
              await recordAuditEventInTransaction(tx, {
                action: "phone.blocked",
                actor: { type: "user", id: call.userId },
                spaceId: call.spaceId,
                metadata: { origin: "caller" },
              });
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
        return call.spaceId;
      }),
    );
    if (!savedIn) return false;
    if (change.kind === "stop" && events.publishSpaceChange)
      await bestEffort(
        "refresh the Space block list",
        events.publishSpaceChange(savedIn, "phoneBlocks"),
      );
    return true;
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

// A completed redirect may never acquire a second media holder.
export async function reviewLostHandover(
  deps: Parameters<typeof refreshOutcome>[0] & { events: BlockEvents; review?: Reviewer },
  id: string,
) {
  const call = await runAsSystem("read a call that ended between media holders", () =>
    deps.prisma.phoneCall.findUnique({
      where: { id },
      select: {
        id: true,
        threadId: true,
        userId: true,
        spaceId: true,
        botId: true,
        transcript: true,
        facts: true,
      },
    }),
  );
  if (!call || PlanState.safeParse(call.facts).data?.optedOut) return;
  const answer = readPhoneCallLines(call)
    .filter((l) => l.speaker === "party")
    .map((l) => l.text)
    .join("\n")
    .trim();
  const judge = deps.review;
  if (!answer) return;
  const result = await suppressionReview(
    judge ? (input, signal) => judge(call, input, signal) : undefined,
    answer,
  );
  if (result === "clear" || result === "unchecked") return;
  await callbackStore(
    deps.prisma,
    id,
    "ended",
    deps.events,
  )({ kind: result === "block" ? "stop" : "unchecked" });
  await refreshOutcome(deps, call);
}
