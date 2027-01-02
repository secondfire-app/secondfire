import type { HomeCall } from "@secondfire/contracts";
import { isSecondfirePilot } from "@secondfire/core";
import { unansweredSince } from "@secondfire/core/secondfire-home";
import type { PhoneCall, Prisma, PrismaClient, ThreadEvents } from "@secondfire/db";
import { contentEncryptionOf, runAsSystem, runAsSystemInTransaction } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { PlanState } from "./plan.js";
import { destination } from "./store.js";

export { phoneCallBlock, phoneCallCardNonce } from "../phone-call-cards.js";

type Call = Pick<
  PhoneCall,
  | "id"
  | "toNumber"
  | "facts"
  | "status"
  | "endReason"
  | "endedAt"
  | "wakePending"
  | "userHangupPending"
>;

function stateOf(call: Call, since: number): HomeCall["status"] | undefined {
  if (call.userHangupPending || call.wakePending) return;
  const plan = Array.isArray(call.facts) ? undefined : PlanState.safeParse(call.facts).data;
  if ((!Array.isArray(call.facts) && !plan) || plan?.optedOut || plan?.unchecked || plan?.handledAt)
    return;
  if (call.status !== "ended") {
    if (
      !call.endedAt &&
      (call.status === "dialing" || call.status === "connected" || call.status === "on_hold")
    )
      return call.status;
    return;
  }
  if (!call.endedAt) return;
  // A noisy line can also result in a handoff. Do not claim the other party asked.
  if (plan?.human) return plan.booking?.changeRequested ? "change" : "follow_up";
  if (call.endedAt.getTime() < since) return;
  if (call.endReason === "busy" || call.endReason === "no_answer") return call.endReason;
}

/** Check the Space's present block list as well as the decision recorded on this particular call. */
export async function homeCallStatuses(
  prisma: PrismaClient,
  spaceId: string,
  calls: Call[],
  tx?: Prisma.TransactionClient,
) {
  const statuses = new Map<string, HomeCall["status"]>();
  if (!contentEncryptionOf(prisma)?.ring) return statuses;
  const destinations = new Map<string, string>();
  const since = unansweredSince(Date.now());
  for (const call of calls) {
    const status = stateOf(call, since);
    if (!status) continue;
    destinations.set(call.id, await destination(prisma, spaceId, call.toNumber));
    statuses.set(call.id, status);
  }
  if (!destinations.size) return statuses;
  const hashes = [...destinations.values()];
  const check = async () => (tx ?? prisma).$queryRaw<{ destination: string }[]>`
    SELECT destination FROM phone_callback_blocks
    WHERE "spaceId"=${spaceId} AND destination = ANY(${hashes}::text[])`;
  const reason = "exclude blocked destinations from the caller's own follow-ups";
  const rows = tx
    ? await runAsSystemInTransaction(tx, reason, check)
    : await runAsSystem(reason, check);
  const blocked = new Set(rows.map((row) => row.destination));
  for (const [id, hash] of destinations) if (blocked.has(hash)) statuses.delete(id);
  return statuses;
}

export function homeCallScope(spaceId: string, userId: string) {
  return `home-calls:${JSON.stringify([spaceId, userId])}`;
}

export function notifyHomeCalls(
  events: Pick<ThreadEvents, "publishSpaceChange">,
  owner: { spaceId: string; userId: string },
) {
  if (!isSecondfirePilot() || !events.publishSpaceChange) return;
  return bestEffort(
    "refresh the caller's list",
    events.publishSpaceChange(homeCallScope(owner.spaceId, owner.userId), "homeCalls"),
  );
}

/** Keep the existing thread notification, including the first response marker, and update Home. */
export async function notifyCallCard(
  events: Pick<ThreadEvents, "publishSpaceChange" | "notify">,
  owner: { spaceId: string; userId: string; threadId: string },
  seq?: number,
  firstResponseRunId?: string,
) {
  void notifyHomeCalls(events, owner);
  if (seq !== undefined)
    await bestEffort(
      "notify a phone call card change",
      events.notify(owner.threadId, seq, firstResponseRunId),
    );
}
