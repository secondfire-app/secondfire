import { randomUUID } from "node:crypto";
import {
  bindKoalaPracticeWork,
  createDb,
  createKoalaPractice,
  listKoalaWorkEvents,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  claimApprovedEffect,
  claimIntendedEffect,
  completeExternalEffect,
} from "./approvals/approval-effect.js";
import { koalaApprovalFixture } from "./koala-approvals.test-support.js";

/**
 * Koala fork, memoria fase 5 (decisione del 19/11), on PostgreSQL with the restricted login: an
 * email with an attachment sent from a practice's chat is an important outcome. It leaves only
 * with the named approval of that request, and once sent it is one of the practice's outcomes.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala practice emails on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let fixture: ReturnType<typeof koalaApprovalFixture>;
  const owner = () => ({ spaceId: company.spaceId, userId: company.people.owner });
  const intendedEmail = (request: Record<string, unknown>) =>
    runAsSystem("test fixture: an email the agent wants to send", async () => {
      const base = {
        spaceId: company.spaceId,
        botId: company.botId,
        threadId: company.threadId,
        userId: company.people.owner,
      };
      const task = await db.prisma.task.create({
        data: { ...base, prompt: "Invented", status: "running" },
      });
      const run = await db.prisma.run.create({
        data: { ...base, taskId: task.id, status: "running", trigger: "user_message" },
      });
      return (
        await db.prisma.externalEffect.create({
          data: {
            spaceId: company.spaceId,
            runId: run.id,
            kind: "gmail_send_email",
            idempotencyKey: `koala-email-${randomUUID()}`,
            status: "intended",
            request: request as never,
          },
        })
      ).id;
    });
  // The worker starts what the gate let through, in the run's own context.
  const worker = <T>(work: () => Promise<T>) =>
    runAsTenant({ ...owner(), workPractices: [practiceId] }, work);

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "email-pratica");
    practiceId = (
      await runAsTenant(owner(), () =>
        createKoalaPractice(db.prisma, owner(), {
          clientName: "Cliente Email",
          title: "Pratica email",
        }),
      )
    ).id;
    await runAsTenant(owner(), () =>
      bindKoalaPracticeWork(db.prisma, owner(), { practiceId, threadId: company.threadId }),
    );
    fixture = koalaApprovalFixture(db.prisma, company);
  });
  afterAll(async () => {
    await db?.pool.end();
  });

  it("does not leave without a named approval, whatever rule would let it", async () => {
    const effectId = await intendedEmail({
      to: ["cliente@example.test"],
      attachments: ["parere.pdf"],
    });
    await expect(worker(() => claimIntendedEffect(db.prisma, effectId))).rejects.toThrow(
      /attachment in a practice needs a named approval/,
    );
    // An email without an attachment is not an important outcome: rules still apply to it.
    const plain = await intendedEmail({ to: ["cliente@example.test"], text: "Ricevuto." });
    expect(await worker(() => claimIntendedEffect(db.prisma, plain))).toBe(true);
  });

  it("leaves once approved by name, and is recorded among the practice's outcomes", async () => {
    const request = { to: ["cliente@example.test"], attachments: ["contratto.pdf"] };
    const action = await fixture.waitingAction(request);
    expect((await fixture.answer(action, "email")).ok).toBe(true);
    expect(await worker(() => claimApprovedEffect(db.prisma, action.effectId))).toBe(true);
    expect(
      await worker(() =>
        completeExternalEffect(db.prisma, action.effectId, "executing", { sent: true }),
      ),
    ).toBe(true);
    const outcomes = await runAsTenant(
      owner(),
      () =>
        db.prisma.$queryRaw<
          Array<{ kind: string; status: string; approvalId: string | null; practiceId: string }>
        >`
        SELECT kind, status, "approvalId", "practiceId" FROM koala_outcomes WHERE "effectId" = ${action.effectId}`,
    );
    expect(outcomes).toEqual([
      expect.objectContaining({ kind: "practice_email", status: "delivered", practiceId }),
    ]);
    expect(outcomes[0]!.approvalId).toBeTruthy();
    const events = await runAsTenant(owner(), () =>
      listKoalaWorkEvents(db.prisma, owner(), { category: "outcome" }),
    );
    expect(events.map((event) => event.event)).toContain("email.delivered");
    expect(JSON.stringify(events)).not.toContain("cliente@example.test");
  });
});
