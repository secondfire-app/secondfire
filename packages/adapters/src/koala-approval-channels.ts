import type { JobPublisher } from "@rakazo/adapter-kit";
import type { KoalaApprovalChannel, PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  findKoalaPendingApproval,
  findKoalaPendingApprovalByCode,
  isKoalaApprovalChannel,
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
  const answered = await runAsTenant({ spaceId: pending.spaceId, userId: readAs }, () =>
    deps.events.answerRunInput({
      spaceId: pending.spaceId,
      threadId: pending.threadId,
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
    const now = await findKoalaPendingApproval(deps.prisma, pending.id);
    return {
      ok: false,
      reason: now?.status === "expired" || now?.expired ? "expired" : "answered",
    };
  }
  await wakeRun(deps.jobs, pending.runId);
  return { ok: true, runId: pending.runId };
}
