import type { Prisma, PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { readPhoneCallLines } from "../phone-call-readers.js";
import { PlanState } from "./plan.js";
import type { Reviewer } from "./review.js";
import { suppressionReview } from "./review.js";
import { blockedCall, callbackStore, destination, refreshOutcome } from "./store.js";

/** Nobody waits on a line here, so the check may take longer than at the end of a call. */
const CHECK_MS = 15_000;

/**
 * Whatever the other side says may be a request not to be called again, and only the check at the
 * end can tell. From the moment their words are on record until then, their number is not called.
 */
export async function awaitCheck(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  callId: string,
  lines: readonly { speaker: string }[],
) {
  if (!lines.some(({ speaker }) => speaker === "party")) return;
  const open = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM phone_callback_checks WHERE call_id=${callId}`;
  if (open.length) return;
  const { spaceId, toNumber } = await tx.phoneCall.findUniqueOrThrow({
    where: { id: callId },
    select: { spaceId: true, toNumber: true },
  });
  const token = await destination(prisma, spaceId, toNumber);
  await tx.$executeRaw`
    INSERT INTO phone_callback_checks(call_id,"spaceId",destination)
    VALUES (${callId},${spaceId},${token}) ON CONFLICT DO NOTHING`;
}

type Deps = Parameters<typeof refreshOutcome>[0] & { review?: Reviewer };

/** Refuses a blocked number, and one with an open check that cannot be completed now. */
export async function refusedCall(deps: Deps, spaceId: string, to: string) {
  const { prisma } = deps;
  return runAsSystem("check callback suppression", async () => {
    const token = await destination(prisma, spaceId, to);
    const open = await prisma.$queryRaw<{ call_id: string }[]>`
      SELECT call_id FROM phone_callback_checks
      WHERE "spaceId"=${spaceId} AND destination=${token}`;
    for (const { call_id: id } of open)
      await bestEffort("check what was said on a call", completeCheck(deps, id, CHECK_MS));
    return blockedCall(prisma, spaceId, to);
  });
}

/** The last look, right before dialing: everything saved or reserved since the first took time. */
export function refusedNow(prisma: PrismaClient, spaceId: string, to: string) {
  return runAsSystem("check a number right before calling it", () =>
    blockedCall(prisma, spaceId, to),
  );
}

/** Checks a call that is over, when the process that carried it could not. */
export async function completeCheck(deps: Deps, id: string, withinMs?: number) {
  const { prisma, review } = deps;
  const call = await runAsSystem("read what was said on a call that is over", () =>
    prisma.phoneCall.findUnique({
      where: { id, status: "ended" },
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
  if (!call) return;
  const answer = readPhoneCallLines(call)
    .filter((line) => line.speaker === "party")
    .map((line) => line.text)
    .join("\n")
    .trim();
  const known = !answer || PlanState.safeParse(call.facts).data?.optedOut;
  const result = known
    ? "clear"
    : await suppressionReview(
        review && ((input, signal) => review(call, input, signal)),
        answer,
        withinMs,
      );
  await callbackStore(prisma, id, "ended")({ kind: AFTER_CHECK[result] });
  await refreshOutcome(deps, call);
}

/** Without a personal model there is no check. The voice on the call has its own way to block. */
export const AFTER_CHECK = {
  block: "stop",
  clear: "checked",
  unchecked: "checked",
  "": "unchecked",
} as const;
