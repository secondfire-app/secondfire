import { randomUUID } from "node:crypto";
import type { JobPublisher } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { createThreadEvents, pauseRunForInput, runAsSystem, runAsTenant } from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { expect } from "vitest";
import { buildApprovalAskBlock } from "./approvals/approval-ask.js";
import { koalaAnswerPendingApproval } from "./koala-approval-channels.js";

/**
 * Koala fork, memoria fase 5: an invented run of the owner's agent that pauses on one action the
 * way the executor pauses it, and the ways to answer it from a channel.
 */
export type KoalaWaitingAction = { runId: string; effectId: string; pendingId: string };

export function koalaApprovalFixture(prisma: PrismaClient, company: KoalaPracticeCompany) {
  const jobs: string[] = [];
  const publisher = {
    async enqueue(job: { payload?: unknown }) {
      jobs.push(JSON.stringify(job));
    },
    async enqueueIn() {},
  } as unknown as JobPublisher;
  const events = createThreadEvents(prisma);
  const owner = company.people.owner;
  /** A run of the owner's agent that pauses, the way the executor pauses it, on one action. */
  async function waitingAction(
    request: Record<string, unknown>,
    trigger = "user_message",
  ): Promise<KoalaWaitingAction> {
    const { runId, effectId, attemptId } = await runAsSystem("test fixture: a run", async () => {
      const base = {
        spaceId: company.spaceId,
        botId: company.botId,
        threadId: company.threadId,
        userId: owner,
      };
      const task = await prisma.task.create({
        data: { ...base, prompt: "Invented task", status: "running" },
      });
      const run = await prisma.run.create({
        data: {
          ...base,
          taskId: task.id,
          status: "running",
          trigger,
          leaseOwner: "worker-a",
          leaseFence: 1,
        },
      });
      const attempt = await prisma.attempt.create({
        data: { runId: run.id, fence: 1, status: "running" },
      });
      const effect = await prisma.externalEffect.create({
        data: {
          spaceId: company.spaceId,
          runId: run.id,
          kind: "gmail_send_email",
          idempotencyKey: `koala-approval-${randomUUID()}`,
          status: "intended",
          request: request as never,
        },
      });
      return { runId: run.id, effectId: effect.id, attemptId: attempt.id };
    });
    const paused = await runAsTenant(
      { spaceId: company.spaceId, userId: owner, workPractices: [] },
      () =>
        pauseRunForInput(prisma, {
          spaceId: company.spaceId,
          threadId: company.threadId,
          botId: company.botId,
          runId,
          attemptId,
          leaseOwner: "worker-a",
          leaseFence: 1,
          blocks: [buildApprovalAskBlock(effectId, "gmail_send_email", request, [])],
        }),
    );
    expect(paused).not.toBe(false);
    const [pending] = await runAsSystem(
      "test read",
      () =>
        prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM koala_pending_approvals WHERE "effectId" = ${effectId}`,
    );
    return { runId, effectId, pendingId: pending!.id };
  }
  const answer = (
    action: KoalaWaitingAction,
    channel: "chat" | "email" | "whatsapp",
    decision: "allow" | "deny" = "allow",
    userId = owner,
  ) =>
    koalaAnswerPendingApproval(
      { prisma, events, jobs: publisher },
      { pendingId: action.pendingId, userId, decision, channel },
    );
  const state = (action: KoalaWaitingAction) =>
    runAsSystem("test read", async () => {
      const [row] = await prisma.$queryRaw<
        Array<{ run: string; effect: string; pending: string; version: string }>
      >`SELECT r.status AS run, e.status AS effect, p.status AS pending,
          koala_effect_version(e.request) AS version
        FROM runs r JOIN external_effects e ON e."runId" = r.id
        JOIN koala_pending_approvals p ON p."effectId" = e.id WHERE e.id = ${action.effectId}`;
      return row!;
    });
  return { jobs, events, publisher, waitingAction, answer, state };
}
