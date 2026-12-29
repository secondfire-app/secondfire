import type { BackgroundJob, JobPublisher } from "@secondfire/adapter-kit";
import type { HomeSendInput } from "@secondfire/contracts";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import { dropHomeSend, runAsTenant } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import { wakeRun } from "../../runs/wakeups/wake-run.js";
import type { HeldSend, Viewer } from "./receipt.js";
import { publicReceipt, receipt, record, sameCard } from "./receipt.js";
import { liveSession, lockThread, readProposal } from "./review.js";

type Services = {
  prisma: PrismaClient;
  jobs: JobPublisher;
  events: Pick<ThreadEvents, "answerRunInput" | "publishSpaceChange">;
};
const enabled = () => pilotEnabled() && pilotWorkspaceAppEnabled("dashboard");
/** The release path only runs inside this interval, using a fresh database time. */
export function sendPhase(now: number, releaseAt: number) {
  if (now < releaseAt) return "held";
  return now < releaseAt + 30_000 ? "due" : "invalid";
}
const key = (id: string) => `approval.release:${id}`;
const recovery = (row: HeldSend, at: Date): BackgroundJob => ({
  name: "approval.release",
  payload: { runId: row.runId, version: row.version },
  availableAt: at,
  replaceKey: key(row.version),
});

function schedule(deps: Services, row: HeldSend) {
  const wait = Math.max(0, row.releaseAt.getTime() - row.serverTime.getTime());
  setTimeout(() => {
    void runAsTenant({ spaceId: row.spaceId, userId: row.userId }, async () => {
      try {
        await releaseSend(deps, row);
      } catch {
        // The original backup still exists if the database is temporarily unreachable.
        await deps.jobs.enqueue(recovery(row, new Date()));
      }
    }).catch(() => getLogger().warn("Home send recovery remains scheduled"));
  }, wait + 2).unref();
}

/** One version is the idempotency key on every device. A cancel may overtake its reserve. */
export async function decideSend(
  deps: Services,
  actor: Viewer,
  sessionId: string,
  input: HomeSendInput,
) {
  const { version, action } = input;
  const { prisma, events, jobs } = deps;
  let changed = false;
  const row = await prisma.$transaction(async (tx) => {
    await lockThread(tx, actor.spaceId, input.threadId);
    if (!(await liveSession(tx, actor, sessionId))) return;
    const previous = await receipt(tx, version);
    if (previous) {
      if (!sameCard(previous, actor, input)) return;
      if (previous.state !== "held") return previous;
      const overdue =
        sendPhase(previous.serverTime.getTime(), previous.releaseAt.getTime()) === "invalid";
      if (!overdue && action !== "cancel") return previous;
      changed = await dropHomeSend(tx, previous, overdue ? "overdue" : "cancelled");
      if (changed) await jobs.cancelIn(tx, key(version));
      return receipt(tx, version);
    }
    if (action === "status" || !enabled()) return;
    const mail = await readProposal(tx, actor, input, "lock");
    if (mail?.review?.version !== version || mail.review.held) return;
    const created = await record(
      tx,
      actor,
      sessionId,
      input,
      mail.deadline ? new Date(mail.deadline) : null,
    );
    if (!created) return;
    if (created.state === "held")
      await jobs.enqueueIn(tx, recovery(created, new Date(created.releaseAt.getTime() + 1000)));
    changed = true;
    return created;
  });
  if (!row) return null;
  if (changed) {
    if (row.state === "held") schedule(deps, row);
    await events.publishSpaceChange?.(row.spaceId, "runs");
  }
  return publicReceipt(row);
}

/** The local timer and durable backup compete for the same ordinary card answer. */
export async function releaseSend(deps: Services, job: { runId: string; version: string }) {
  const { prisma, events, jobs } = deps;
  const row = await receipt(prisma, job.version);
  if (row?.state !== "held" || row.runId !== job.runId) return;
  const phase = sendPhase(row.serverTime.getTime(), row.releaseAt.getTime());
  if (phase === "held") {
    schedule(deps, row);
    return;
  }
  const { spaceId, userId, threadId, messageId, runId, approvalEffectId, version } = row;
  const answered =
    phase === "due" &&
    enabled() &&
    (await events.answerRunInput({
      spaceId,
      threadId,
      messageId,
      runId,
      approvalEffectId,
      answeredByUserId: userId,
      answer: "allow",
      homeRelease: {
        id: version,
        async verify(tx) {
          if (!(await liveSession(tx, row, row.sessionId))) return false;
          const mail = await readProposal(tx, row, row, "lock");
          const held = mail?.review?.held;
          if (!held || held.version !== version) return false;
          const at = Date.parse(held.serverTime);
          return (
            sendPhase(at, row.releaseAt.getTime()) === "due" &&
            (!mail.deadline || at < Date.parse(mail.deadline))
          );
        },
      },
    }));
  if (answered) {
    await wakeRun(jobs, runId);
    await jobs.cancel(key(version));
    return;
  }
  const changed = await prisma.$transaction(async (tx) => {
    await lockThread(tx, spaceId, threadId);
    if (!(await dropHomeSend(tx, row, "invalid"))) return false;
    await jobs.cancelIn(tx, key(version));
    return true;
  });
  if (changed) await events.publishSpaceChange?.(spaceId, "runs");
}
