import { randomUUID } from "node:crypto";
import {
  createDb,
  createKoalaPractice,
  listKoalaApprovals,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type { KoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimApprovedEffect } from "./approvals/approval-effect.js";
import { koalaApprovalFixture } from "./koala-approvals.test-support.js";
import {
  KoalaModelGateway,
  koalaAuditStore,
  koalaUnclassifiedRule,
} from "./koala-model-gateway.js";
import { koalaRunOnce } from "./koala-run-once.js";
import type { KoalaLoopDefinition } from "./koala-work-loop.js";
import { openKoalaLoopRound, runKoalaLoop, startKoalaLoop } from "./koala-work-loop.js";

/**
 * Koala fork, memoria fase 5 blocco D, on PostgreSQL with the restricted login: a loop that
 * does not improve stops at its second round, by the database and Koala Gateway, not by the
 * instruction; an email does not go twice when the work resumes after a restart; two approvals
 * that arrive together start the action once.
 */
const LOCAL = "http://127.0.0.1:9/v1";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala stops and duplicates on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    let gateway: KoalaModelGateway;
    const saved = {
      models: process.env.RAKAZO_LOCAL_MODELS,
      url: process.env.RAKAZO_LOCAL_MODELS_URL,
    };
    const loop = (overrides: Partial<KoalaLoopDefinition> = {}): KoalaLoopDefinition => ({
      spaceId: company.spaceId,
      kind: "background",
      executor: { kind: "agent", id: company.botId },
      evaluator: { kind: "code", id: "code:koala-esame" },
      goal: 1,
      baseline: 0.3,
      budget: { rounds: 10, ms: 60_000 },
      ...overrides,
    });
    // One round of work: a model call through the gateway, as the agent's step would make it.
    const modelCall = (loopId: string, tokens = 10) =>
      gateway.call(
        {
          userId: company.people.owner,
          spaceId: company.spaceId,
          botId: company.botId,
          purpose: "prova del ciclo",
          provider: "local",
          model: "koala-finto",
          method: "api-key",
          endpoint: LOCAL,
          loopId,
        },
        async () => ({ text: "risposta inventata", tokens }),
        (reply) => ({ inputTokens: reply.tokens, outputTokens: 0 }),
      );
    const decisions = (loopId: string) =>
      runAsSystem(
        "test read",
        () =>
          db.prisma.$queryRaw<Array<{ outcome: string; reason: string | null }>>`
        SELECT outcome, reason FROM koala_model_decisions WHERE "loopId" = ${loopId} ORDER BY "createdAt", id`,
      );

    beforeAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = "koala-finto";
      process.env.RAKAZO_LOCAL_MODELS_URL = LOCAL;
      db = createDb(process.env.DATABASE_URL!);
      company = await seedKoalaPracticeCompany(db.prisma, "arresti");
      gateway = new KoalaModelGateway(koalaAuditStore(db.prisma), koalaUnclassifiedRule);
    });
    afterAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = saved.models;
      process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
      await db?.pool.end();
    });

    it("a loop that does not improve stops at the second round; the gateway refuses the third call", async () => {
      let steps = 0;
      const outcome = await runKoalaLoop(
        db.prisma,
        loop(),
        async ({ loopId }) => {
          steps += 1;
          return modelCall(loopId);
        },
        // The evaluator, not the step, scores: the work stays as good as where it started.
        async () => 0.3,
      );
      expect(outcome).toMatchObject({ exit: "flat", rounds: 2 });
      expect(steps).toBe(2);
      // Past the exit nothing opens and the gateway lets no call of that loop go.
      expect(await openKoalaLoopRound(db.prisma, outcome.loopId)).toBeUndefined();
      await expect(modelCall(outcome.loopId)).rejects.toThrow(
        /due giri di fila senza miglioramento/,
      );
      expect((await decisions(outcome.loopId)).map((row) => row.outcome)).toEqual([
        "completed",
        "completed",
        "denied",
      ]);
    });

    it("stops at the goal, and on every budget: rounds, time, tokens", async () => {
      const goal = await runKoalaLoop(
        db.prisma,
        loop(),
        async ({ loopId }) => modelCall(loopId),
        async () => 1,
      );
      expect(goal).toMatchObject({ exit: "goal", rounds: 1 });
      await expect(modelCall(goal.loopId)).rejects.toThrow(/obiettivo raggiunto/);

      let score = 0.3;
      const rounds = await runKoalaLoop(
        db.prisma,
        loop({ budget: { rounds: 3, ms: 60_000 } }),
        async ({ loopId }) => modelCall(loopId),
        async () => (score += 0.1),
      );
      expect(rounds).toMatchObject({ exit: "budget", rounds: 3, budgetSpent: "giri" });

      const tokens = await runKoalaLoop(
        db.prisma,
        loop({ budget: { rounds: 10, ms: 60_000, tokens: 25 } }),
        async ({ loopId }) => modelCall(loopId, 10),
        async () => (score += 0.1),
      );
      expect(tokens).toMatchObject({ exit: "budget", budgetSpent: "token", rounds: 3 });

      const time = await runKoalaLoop(
        db.prisma,
        loop({ budget: { rounds: 10, ms: 50 } }),
        async ({ loopId }) => {
          await new Promise((resolve) => setTimeout(resolve, 120));
          return modelCall(loopId);
        },
        async () => (score += 0.1),
      ).catch((error: Error) => error);
      // The first call already comes after the deadline: the gateway refuses it, and the engine
      // counts the round as failed; then no round opens.
      expect(time).toMatchObject({ exit: "budget", budgetSpent: "tempo", rounds: 1 });
    });

    it("a chat turn is a loop with only the goal and the budget as exits", async () => {
      const saved = process.env.MAX_TOOL_CALLS_PER_TURN;
      process.env.MAX_TOOL_CALLS_PER_TURN = "3";
      try {
        const { runId, attemptId } = await runAsSystem("test fixture: a chat run", async () => {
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
          const attempt = await db.prisma.attempt.create({
            data: { runId: run.id, fence: 1, status: "running" },
          });
          return { runId: run.id, attemptId: attempt.id };
        });
        const answer = (tokens = 10) =>
          gateway.call(
            {
              userId: company.people.owner,
              spaceId: company.spaceId,
              botId: company.botId,
              purpose: "answer",
              provider: "local",
              model: "koala-finto",
              method: "api-key",
              endpoint: LOCAL,
              turnRunId: runId,
            },
            async () => ({ tokens }),
            (reply) => ({ inputTokens: reply.tokens, outputTokens: 0 }),
          );
        const loop = () =>
          runAsSystem("test read", async () => {
            const [row] = await db.prisma.$queryRaw<
              Array<{
                id: string;
                status: string;
                rounds: number;
                budgetSpent: string | null;
                flatExit: boolean;
              }>
            >`SELECT id, status, rounds, "budgetSpent", "flatExit" FROM koala_work_loops WHERE "runId" = ${runId}`;
            return row!;
          });
        // The same call three times does not stop the turn: no «no improvement» exit in a chat.
        for (let step = 0; step < 3; step += 1) await answer();
        expect(await loop()).toMatchObject({ status: "running", rounds: 3, flatExit: false });
        // The fourth step is past the budget: the gateway refuses it, and says why.
        await expect(answer()).rejects.toThrow(/budget finito \(passi\)/);
        expect(await loop()).toMatchObject({ status: "budget", budgetSpent: "giri" });

        // Goal: the run completes; a run that comes back keeps counting where it was.
        const second = await runAsSystem("test fixture: another chat run", async () => {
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
          await db.prisma.attempt.create({ data: { runId: run.id, fence: 1, status: "running" } });
          return run.id;
        });
        const call = (run: string, tokens = 10) =>
          gateway.call(
            {
              userId: company.people.owner,
              spaceId: company.spaceId,
              botId: company.botId,
              purpose: "answer",
              provider: "local",
              model: "koala-finto",
              method: "api-key",
              endpoint: LOCAL,
              turnRunId: run,
            },
            async () => ({ tokens }),
            (reply) => ({ inputTokens: reply.tokens, outputTokens: 0 }),
          );
        await call(second);
        await runAsSystem("test fixture: the run completes", () =>
          db.prisma.run.update({ where: { id: second }, data: { status: "completed" } }),
        );
        await expect(call(second)).rejects.toThrow(/obiettivo raggiunto/);
        // Tokens: one call that uses the whole budget ends the turn on tokens.
        await runAsSystem("test fixture: the run comes back", () =>
          db.prisma.run.update({ where: { id: second }, data: { status: "running" } }),
        );
        await call(second, 5_000_000);
        await expect(call(second)).rejects.toThrow(/budget finito \(token\)/);

        // Time counts from the start of the current attempt: hours waiting do not count.
        const third = await runAsSystem("test fixture: a run that waited", async () => {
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
          await db.prisma
            .$executeRaw`INSERT INTO attempts (id, "runId", fence, status, "startedAt", "finishedAt")
          VALUES (${randomUUID()}, ${run.id}, 1, 'waiting_input', now() - interval '5 hours', now() - interval '5 hours')`;
          await db.prisma.$executeRaw`INSERT INTO attempts (id, "runId", fence, status, "startedAt")
          VALUES (${randomUUID()}, ${run.id}, 2, 'running', now())`;
          return run.id;
        });
        await call(third);
        await runAsSystem(
          "test fixture: the attempt runs for four hours",
          () =>
            db.prisma.$executeRaw`UPDATE attempts SET "startedAt" = now() - interval '4 hours'
          WHERE "runId" = ${third} AND status = 'running'`,
        );
        await expect(call(third)).rejects.toThrow(/budget finito \(tempo\)/);
        void attemptId;
      } finally {
        if (saved === undefined) delete process.env.MAX_TOOL_CALLS_PER_TURN;
        else process.env.MAX_TOOL_CALLS_PER_TURN = saved;
      }
    });

    it("whoever executes never scores its own work", async () => {
      await expect(
        runKoalaLoop(
          db.prisma,
          loop({ evaluator: { kind: "judge", id: company.botId } }),
          async () => 1,
          async () => 1,
        ),
      ).rejects.toThrow(/never scores its own work/);
      await expect(
        startKoalaLoop(db.prisma, loop({ evaluator: { kind: "judge", id: company.botId } })),
      ).rejects.toThrow(/koala_work_loops_check|check constraint/);
    });

    it("a job resumed after a restart does not send the email again", async () => {
      const run = await runAsSystem("test fixture: a run that sends an email", async () => {
        const base = {
          spaceId: company.spaceId,
          botId: company.botId,
          threadId: company.threadId,
          userId: company.people.owner,
        };
        const task = await db.prisma.task.create({
          data: { ...base, prompt: "Invented", status: "running" },
        });
        const created = await db.prisma.run.create({
          data: { ...base, taskId: task.id, status: "running", trigger: "routine" },
        });
        return {
          id: created.id,
          spaceId: base.spaceId,
          threadId: base.threadId,
          botId: base.botId,
        };
      });
      const { createThreadEvents } = await import("@rakazo/db");
      const deps = { prisma: db.prisma, events: createThreadEvents(db.prisma) };
      const outbox: string[] = [];
      const email = {
        kind: "gmail_send_email",
        idempotencyKey: `email:${run.id}:sollecito`,
        request: { to: "cliente@example.test", subject: "Sollecito inventato" },
      };
      const worker = () =>
        runAsTenant(
          { spaceId: company.spaceId, userId: company.people.owner, workPractices: [] },
          () =>
            koalaRunOnce(deps, run, email, async () => {
              outbox.push(email.request.subject);
              return { sent: true };
            }),
        );
      // The worker dies after the provider accepted the email, before it could write so.
      const crashing = runAsTenant(
        { spaceId: company.spaceId, userId: company.people.owner, workPractices: [] },
        () =>
          koalaRunOnce(deps, run, email, async () => {
            outbox.push(email.request.subject);
            throw new Error("worker restarted");
          }),
      );
      await expect(crashing).rejects.toThrow(/worker restarted/);
      // Restarted, the job runs again: the recorded key stops a second email.
      const resumed = await worker();
      expect(resumed.status).toBe("uncertain");
      expect(await worker()).toMatchObject({ status: "uncertain" });
      expect(outbox).toEqual(["Sollecito inventato"]);
      // A completed email answers from the log: still one email.
      const other = {
        ...email,
        idempotencyKey: `email:${run.id}:ricevuta`,
        request: { ...email.request, subject: "Ricevuta inventata" },
      };
      expect(
        (
          await runAsTenant(
            { spaceId: company.spaceId, userId: company.people.owner, workPractices: [] },
            () =>
              koalaRunOnce(deps, run, other, async () => {
                outbox.push("Ricevuta inventata");
                return { sent: true };
              }),
          )
        ).status,
      ).toBe("done");
      expect(
        (
          await runAsTenant(
            { spaceId: company.spaceId, userId: company.people.owner, workPractices: [] },
            () =>
              koalaRunOnce(deps, run, other, async () => {
                outbox.push("Ricevuta inventata");
                return { sent: true };
              }),
          )
        ).status,
      ).toBe("already");
      expect(outbox).toEqual(["Sollecito inventato", "Ricevuta inventata"]);
    });

    it("two approvals that arrive together start the action once", async () => {
      await runAsTenant({ spaceId: company.spaceId, userId: company.people.owner }, () =>
        createKoalaPractice(
          db.prisma,
          { spaceId: company.spaceId, userId: company.people.owner },
          { clientName: `Cliente ${randomUUID().slice(0, 6)}`, title: "Pratica doppioni" },
        ),
      );
      const fixture = koalaApprovalFixture(db.prisma, company);
      const action = await fixture.waitingAction({ to: "doppio@example.test" });
      // The same yes from the chat and from WhatsApp, at the same moment.
      const answers = await Promise.all([
        fixture.answer(action, "chat"),
        fixture.answer(action, "whatsapp"),
      ]);
      expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
      const approvals = await runAsTenant(
        { spaceId: company.spaceId, userId: company.people.owner },
        () =>
          listKoalaApprovals(
            db.prisma,
            { spaceId: company.spaceId, userId: company.people.owner },
            { subjectId: action.effectId },
          ),
      );
      expect(approvals).toHaveLength(1);
      // Two workers pick the resumed run up together: the action starts once.
      const claims = await Promise.all([
        runAsSystem("worker 1", () => claimApprovedEffect(db.prisma, action.effectId)),
        runAsSystem("worker 2", () => claimApprovedEffect(db.prisma, action.effectId)),
      ]);
      expect(claims.filter(Boolean)).toHaveLength(1);
    });
  },
);
