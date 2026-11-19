import {
  bindKoalaPracticeWork,
  createDb,
  createKoalaPractice,
  listKoalaApprovals,
  listKoalaEpisodes,
  revokeKoalaApproval,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimApprovedEffect } from "./approvals/approval-effect.js";
import { expireApprovalCard } from "./approvals/approval-expiry.js";
import { koalaAnswerPendingApproval } from "./koala-approval-channels.js";
import { koalaApprovalFixture } from "./koala-approvals.test-support.js";

/**
 * Koala fork, memoria fase 5 blocco A, on PostgreSQL with the restricted login: a run pauses on
 * an approval with a pending id; the answer comes later from another channel and names who,
 * what, when, where and which version; the run resumes from the same point; the approval is
 * good for that one action; a revoked or expired permission restarts nothing.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala named approvals on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let practiceId: string;
  let fixture: ReturnType<typeof koalaApprovalFixture>;
  const owner = () => ({ spaceId: company.spaceId, userId: company.people.owner });

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    company = await seedKoalaPracticeCompany(db.prisma, "approvazioni");
    await runAsSystem("test fixture: the owner's name", () =>
      db.prisma.user.update({
        where: { id: company.people.owner },
        data: { name: "Titolare Inventato" },
      }),
    );
    practiceId = (
      await runAsTenant(owner(), () =>
        createKoalaPractice(db.prisma, owner(), {
          clientName: "Cliente Approvazioni",
          title: "Pratica approvazioni",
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

  it("resumes the paused run from an email answer, naming who, what, when, where and which version", async () => {
    const action = await fixture.waitingAction({
      to: "cliente@example.test",
      subject: "Inventato",
    });
    expect(action.pendingId).toMatch(/^kp_[0-9a-f]{32}$/);
    expect(await fixture.state(action)).toMatchObject({
      run: "waiting_input",
      effect: "intended",
      pending: "waiting",
    });
    // Another person of the company cannot answer for the owner.
    expect(await fixture.answer(action, "whatsapp", "allow", company.people.memberA)).toEqual({
      ok: false,
      reason: "not_allowed",
    });
    const before = fixture.jobs.length;
    expect(await fixture.answer(action, "email")).toEqual({ ok: true, runId: action.runId });
    // Resumed from the same point: the run is queued again, with the same action approved.
    const now = await fixture.state(action);
    expect(now).toMatchObject({ run: "queued", effect: "approved", pending: "answered" });
    expect(fixture.jobs.length).toBe(before + 1);
    const [approval] = await runAsTenant(owner(), () =>
      listKoalaApprovals(db.prisma, owner(), { subjectKind: "action", subjectId: action.effectId }),
    );
    expect(approval).toMatchObject({
      decision: "approved",
      approverUserId: company.people.owner,
      approverName: "Titolare Inventato",
      channel: "email",
      subjectVersion: now.version,
      pendingId: action.pendingId,
      runId: action.runId,
      state: "valid",
    });
    expect(approval!.decidedAt).toBeInstanceOf(Date);
    // The decision is an episode of the practice the chat works for, without the request.
    const episodes = await runAsTenant(owner(), () =>
      listKoalaEpisodes(db.prisma, owner(), practiceId),
    );
    const decision = episodes.find((episode) => episode.externalEffectId === action.effectId);
    expect(decision).toMatchObject({ kind: "decision", origin: "person" });
    expect(decision!.summary).toContain("Titolare Inventato");
    expect(decision!.summary).toContain("canale email");
    expect(decision!.summary).not.toContain("cliente@example.test");
    // The same answer again changes nothing.
    expect(await fixture.answer(action, "chat")).toEqual({ ok: false, reason: "answered" });
  });

  it("is good for that one action only: used once, never for another request", async () => {
    const action = await fixture.waitingAction({ to: "uno@example.test" });
    expect((await fixture.answer(action, "chat")).ok).toBe(true);
    // A different request under the same approval is refused when the change commits.
    await expect(
      runAsTenant(owner(), () =>
        db.prisma.$transaction(
          (tx) =>
            tx.$executeRaw`UPDATE external_effects SET request = '{"to":"altro@example.test"}'::jsonb
            WHERE id = ${action.effectId}`,
        ),
      ),
    ).rejects.toThrow(/named approval of that exact request/);
    // The action starts once; the approval is then used and starts nothing else.
    const claims = await Promise.all([
      runAsSystem("worker", () => claimApprovedEffect(db.prisma, action.effectId)),
      runAsSystem("worker", () => claimApprovedEffect(db.prisma, action.effectId)),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const [approval] = await runAsTenant(owner(), () =>
      listKoalaApprovals(db.prisma, owner(), { subjectId: action.effectId }),
    );
    expect(approval!.state).toBe("used");
    expect(
      await runAsTenant(owner(), () => revokeKoalaApproval(db.prisma, owner(), approval!.id)),
    ).toBe("used");
  });

  it("revoked before the action starts: the resumed run never runs it", async () => {
    const action = await fixture.waitingAction({ to: "revoca@example.test" });
    expect((await fixture.answer(action, "whatsapp")).ok).toBe(true);
    const [approval] = await runAsTenant(owner(), () =>
      listKoalaApprovals(db.prisma, owner(), { subjectId: action.effectId }),
    );
    // A company person who did not give it cannot revoke it.
    await expect(
      runAsTenant({ spaceId: company.spaceId, userId: company.people.memberA }, () =>
        revokeKoalaApproval(
          db.prisma,
          { spaceId: company.spaceId, userId: company.people.memberA },
          approval!.id,
        ),
      ),
    ).rejects.toThrow(/Non permesso/);
    expect(
      await runAsTenant(owner(), () =>
        revokeKoalaApproval(db.prisma, owner(), approval!.id, "Cambiato idea"),
      ),
    ).toBe("revoked");
    expect(await fixture.state(action)).toMatchObject({ effect: "denied", pending: "revoked" });
    expect(await runAsSystem("worker", () => claimApprovedEffect(db.prisma, action.effectId))).toBe(
      false,
    );
    expect(await fixture.answer(action, "email")).toEqual({ ok: false, reason: "revoked" });
  });

  it("gives each waiting request a short code of its own, good only while it waits", async () => {
    const first = await fixture.waitingAction({ to: "uno@example.test" });
    const second = await fixture.waitingAction({ to: "due@example.test" });
    const codes = await runAsSystem(
      "test read",
      () =>
        db.prisma.$queryRaw<Array<{ id: string; code: string }>>`
        SELECT id, "shortCode" AS code FROM koala_pending_approvals
        WHERE id IN (${first.pendingId}, ${second.pendingId})`,
    );
    expect(codes).toHaveLength(2);
    for (const row of codes) expect(row.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    expect(codes[0]!.code).not.toBe(codes[1]!.code);
    const code = codes.find((row) => row.id === first.pendingId)!.code;
    // Two waiting requests of the space can never hold the same code.
    await expect(
      runAsSystem(
        "test fixture",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_pending_approvals SET "shortCode" = ${code} WHERE id = ${second.pendingId}`,
      ),
    ).rejects.toThrow(/koala_pending_approvals_open_code|unique/);
    // The code answers, lower case too, as the person asked; then it is gone with the request.
    const answer = () =>
      koalaAnswerPendingApproval(
        { prisma: db.prisma, events: fixture.events, jobs: fixture.publisher },
        {
          code: code.toLowerCase(),
          spaceId: company.spaceId,
          userId: company.people.owner,
          decision: "allow",
          channel: "whatsapp",
        },
      );
    expect(await answer()).toEqual({ ok: true, runId: first.runId });
    expect(await answer()).toEqual({ ok: false, reason: "not_found" });
  });

  it("expired: a late answer from any channel restarts nothing", async () => {
    // An unattended run's card ends after its time; the pending id ends with it.
    const action = await fixture.waitingAction({ to: "tardi@example.test" }, "routine");
    const [row] = await runAsSystem(
      "test read",
      () =>
        db.prisma.$queryRaw<Array<{ expires: boolean }>>`
        SELECT "expiresAt" IS NOT NULL AS expires FROM koala_pending_approvals WHERE id = ${action.pendingId}`,
    );
    expect(row!.expires).toBe(true);
    await runAsSystem(
      "test fixture: the hours pass",
      () =>
        db.prisma
          .$executeRaw`UPDATE koala_pending_approvals SET "expiresAt" = CURRENT_TIMESTAMP - interval '1 hour'
        WHERE id = ${action.pendingId}`,
    );
    expect(await fixture.answer(action, "email")).toEqual({ ok: false, reason: "expired" });
    // The chat card, answered late, is refused too, and the action stays undone.
    const message = await runAsSystem("test read", () =>
      db.prisma.message.findFirstOrThrow({
        where: { runId: action.runId, role: "bot" },
        select: { id: true },
      }),
    );
    expect(
      await runAsTenant(owner(), () =>
        fixture.events.answerRunInput({
          spaceId: company.spaceId,
          threadId: company.threadId,
          runId: action.runId,
          messageId: message.id,
          answeredByUserId: company.people.owner,
          answer: "allow",
        }),
      ),
    ).toBe(false);
    expect(await fixture.state(action)).toMatchObject({
      run: "waiting_input",
      effect: "intended",
    });
    // The card's own expiry closes it as a denial nobody gave; no approval is named.
    await runAsSystem("approval expiry job", () =>
      expireApprovalCard(
        { prisma: db.prisma, events: fixture.events, jobs: fixture.publisher },
        { runId: action.runId, effectId: action.effectId },
      ),
    );
    expect(await fixture.state(action)).toMatchObject({ effect: "denied", pending: "expired" });
    expect(
      await runAsTenant(owner(), () =>
        listKoalaApprovals(db.prisma, owner(), { subjectId: action.effectId }),
      ),
    ).toEqual([]);
  });
});
