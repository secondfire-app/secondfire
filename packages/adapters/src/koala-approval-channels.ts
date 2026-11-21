import type { JobPublisher } from "@rakazo/adapter-kit";
import type { KoalaApprovalChannel, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  findKoalaPendingApproval,
  findKoalaPendingApprovalByCode,
  isKoalaApprovalChannel,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { wakeRun } from "./runs/wakeups/wake-run.js";

/**
 * Koala fork, memoria fase 5 blocco A: one way to answer a waiting run from any channel. The chat
 * card, an email reply or a WhatsApp message all answer the same pending id, as the person the
 * run asked. The answer resumes the run from the point it paused at, with the turn it saved; an
 * expired, revoked or already answered id restarts nothing.
 */
export type KoalaPendingAnswer =
  | { ok: true; runId: string }
  | {
      ok: false;
      reason: "not_found" | "not_allowed" | "expired" | "revoked" | "answered" | "bad_channel";
    };

export async function koalaAnswerPendingApproval(
  deps: {
    prisma: PrismaClient;
    events: Pick<ThreadEvents, "answerRunInput">;
    jobs: Pick<JobPublisher, "enqueue">;
  },
  input: (
    | { pendingId: string }
    /** A short code, «4KX9P2», unique among the waiting requests of the channel's space. */
    | { code: string; spaceId: string }
  ) & {
    /** The person the channel verified: the signed-in user, a checked email sender, a linked phone. */
    userId: string;
    decision: "allow" | "deny";
    channel: KoalaApprovalChannel;
  },
): Promise<KoalaPendingAnswer> {
  if (!isKoalaApprovalChannel(input.channel)) return { ok: false, reason: "bad_channel" };
  const pending =
    "pendingId" in input
      ? await findKoalaPendingApproval(deps.prisma, input.pendingId)
      : await findKoalaPendingApprovalByCode(deps.prisma, {
          spaceId: input.spaceId,
          userId: input.userId,
          code: input.code,
        });
  if (!pending) return { ok: false, reason: "not_found" };
  if (pending.askedUserId !== input.userId) return { ok: false, reason: "not_allowed" };
  if (pending.status === "revoked") return { ok: false, reason: "revoked" };
  if (pending.status === "expired" || (pending.status === "waiting" && pending.expired))
    return { ok: false, reason: "expired" };
  if (pending.status !== "waiting") return { ok: false, reason: "answered" };
  // Koala fork, Johnny: the agent's owner answers a turn of Johnny where that turn's chat is, as
  // its person sees it; the database still checks the owner may answer (thread-ask.ts).
  const readAs =
    pending.runUserId && pending.askedUserId !== pending.runUserId
      ? pending.runUserId
      : input.userId;
  // Koala fork, revisione coordinatore (21/11/2026): a helper's card is posted in the chat it
  // helps, not in the helper's own thread; the answer from Approvazioni looked for it there,
  // failed in silence and the request stayed in the list.
  const cardThreadId = (await koalaCardThread(deps.prisma, pending.messageId)) ?? pending.threadId;
  const answered = await runAsTenant({ spaceId: pending.spaceId, userId: readAs }, () =>
    deps.events.answerRunInput({
      spaceId: pending.spaceId,
      threadId: cardThreadId,
      runId: pending.runId,
      messageId: pending.messageId,
      answeredByUserId: input.userId,
      answer: input.decision,
      channel: input.channel,
    }),
  );
  // Two answers that arrive together: the thread lock lets one through, the other finds the
  // run no longer waiting and changes nothing.
  if (!answered) {
    // Koala fork, revisione coordinatore: a request whose turn no longer waits is not needed any
    // more, so it leaves the list instead of staying there.
    await koalaCloseUnneededPending(deps.prisma, pending);
    const now = await findKoalaPendingApproval(deps.prisma, pending.id);
    return {
      ok: false,
      reason: now?.status === "expired" || now?.expired ? "expired" : "answered",
    };
  }
  await wakeRun(deps.jobs, pending.runId);
  return { ok: true, runId: pending.runId };
}

/** The chat the card was posted in, read as the system: only its id. */
async function koalaCardThread(prisma: PrismaClient, messageId: string) {
  const [row] = await runAsSystem(
    "koala approvals: the chat of a request's card",
    () =>
      prisma.$queryRaw<Array<{ threadId: string }>>`
      SELECT "threadId" FROM messages WHERE id = ${messageId}`,
  );
  return row?.threadId;
}

/** Closes a waiting request whose turn ended or whose action was already decided. */
export async function koalaCloseUnneededPending(
  prisma: PrismaClient,
  pending: { runId: string; effectId: string },
) {
  await runAsSystem(
    "koala approvals: close a request that is no longer needed",
    () =>
      prisma.$queryRaw`
      SELECT koala_pending_approval_expire(p."effectId") AS ended
      FROM koala_pending_approvals p
      WHERE p."effectId" = ${pending.effectId} AND p.status = 'waiting'
        AND (NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = ${pending.runId} AND r.status = 'waiting_input')
          OR NOT EXISTS (SELECT 1 FROM external_effects e WHERE e.id = p."effectId" AND e.status = 'intended'))`,
  );
}
