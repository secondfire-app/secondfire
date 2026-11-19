import { randomUUID } from "node:crypto";
import { koalaDeliverClientDocument } from "@rakazo/adapters";
import { scoreKoalaExam } from "@rakazo/core";
import {
  approveKoalaOutcome,
  createDb,
  createThreadEvents,
  getKoalaOutcome,
  harvestKoalaFactCorrection,
  listKoalaApprovals,
  listKoalaExamQuestions,
  listKoalaWorkEvents,
  proposeKoalaClientDocument,
  proposeKoalaFact,
  runAsSystem,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KoalaCase } from "./koala-memory-case.test-support.js";
import { koalaCasePeople, seedKoalaCase } from "./koala-memory-case.test-support.js";

/**
 * Koala fork, memoria fase 5 blocco E, on PostgreSQL with the restricted login: a fact confirmed
 * in a practice and a document for a client go out only after a named approval; the event log
 * answers what happened without holding what any message said; a person's correction of a
 * fact becomes an exam question without a model call.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala important outcomes on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let c: KoalaCase;
    let as: ReturnType<typeof koalaCasePeople>;
    const recipient = `cliente-${randomUUID().slice(0, 6)}@example.test`;

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
      c = await seedKoalaCase(db.prisma, `esiti-${randomUUID().slice(0, 8)}`);
      as = koalaCasePeople(c.company);
      await runAsSystem("test fixture: names", () =>
        db.prisma.user.update({
          where: { id: c.company.people.memberA },
          data: { name: "Ada Inventata" },
        }),
      );
    }, 120_000);
    afterAll(async () => {
      await db?.pool.end();
    });

    it("a fact is confirmed only with the named approval of who confirms it", async () => {
      const approvals = await as("memberA", (scope) =>
        listKoalaApprovals(db.prisma, scope, {
          subjectKind: "practice_fact",
          subjectId: c.facts.durata.id,
        }),
      );
      expect(approvals).toHaveLength(1);
      expect(approvals[0]).toMatchObject({ decision: "approved", channel: "app", state: "used" });
      // Written straight to the table, a confirmation without its approval is refused.
      const { fact } = await as("memberA", (scope) =>
        proposeKoalaFact(db.prisma, scope, {
          practiceId: c.practices.officine,
          subject: "contratto.rinnovo",
          statement: "Il contratto si rinnova da solo.",
          origin: "person",
        }),
      );
      await expect(
        as(
          "memberA",
          () =>
            db.prisma
              .$executeRaw`UPDATE koala_memory_facts SET status = 'confirmed' WHERE id = ${fact.id}`,
        ),
      ).rejects.toThrow(/named approval of who confirms it/);
    });

    it("a document goes to the client once, and only after a person approved that file by name", async () => {
      const { artifactId, run } = await runAsSystem(
        "test fixture: a document and a run",
        async () => {
          const artifact = await db.prisma.artifact.create({
            data: {
              spaceId: c.company.spaceId,
              userId: c.company.people.memberA,
              name: "lettera-cliente.pdf",
              mimeType: "application/pdf",
              size: 10,
              hash: "a".repeat(64),
              storageKey: `invented-${randomUUID()}`,
            },
          });
          const created = await db.prisma.run.findUniqueOrThrow({ where: { id: c.runs.chat } });
          return {
            artifactId: artifact.id,
            run: {
              id: created.id,
              spaceId: created.spaceId,
              threadId: created.threadId,
              botId: created.botId,
            },
          };
        },
      );
      const agent = <T>(work: (scope: { spaceId: string; userId: string }) => Promise<T>) =>
        as("memberA", work, [c.practices.officine]);
      const outcome = await agent((scope) =>
        proposeKoalaClientDocument(db.prisma, scope, {
          practiceId: c.practices.officine,
          artifactId,
          botId: c.company.botId,
          runId: run.id,
        }),
      );
      expect(outcome).toMatchObject({ status: "proposed", artifactHash: "a".repeat(64) });
      const outbox: string[] = [];
      const deps = { prisma: db.prisma, events: createThreadEvents(db.prisma) };
      const deliver = () =>
        agent((scope) =>
          koalaDeliverClientDocument(
            deps,
            scope,
            run,
            outcome.id,
            {
              kind: "gmail_send_email",
              request: { to: recipient, subject: "Documento inventato" },
            },
            async () => {
              outbox.push(recipient);
              return { sent: true };
            },
          ),
        );
      expect(await deliver()).toEqual({ status: "not_approved" });
      // The agent cannot approve its own delivery; the person of the practice can, from email.
      await expect(
        agent((scope) => approveKoalaOutcome(db.prisma, scope, outcome.id, "chat")),
      ).rejects.toThrow(/Non permesso/);
      const approved = await as("memberA", (scope) =>
        approveKoalaOutcome(db.prisma, scope, outcome.id, "email"),
      );
      expect(approved.status).toBe("approved");
      expect((await deliver()).status).toBe("done");
      expect((await deliver()).status).toBe("already");
      expect(outbox).toEqual([recipient]);
      const delivered = await as("memberA", (scope) =>
        getKoalaOutcome(db.prisma, scope, outcome.id),
      );
      expect(delivered).toMatchObject({ status: "delivered" });
      const [approval] = await as("memberA", (scope) =>
        listKoalaApprovals(db.prisma, scope, {
          subjectKind: "client_document",
          subjectId: outcome.id,
        }),
      );
      expect(approval).toMatchObject({
        approverName: "Ada Inventata",
        channel: "email",
        state: "used",
      });
      // A file changed after its approval does not go.
      const second = await agent((scope) =>
        proposeKoalaClientDocument(db.prisma, scope, {
          practiceId: c.practices.officine,
          artifactId,
        }),
      );
      await as("memberA", (scope) => approveKoalaOutcome(db.prisma, scope, second.id, "app"));
      await runAsSystem("test fixture: the file changes", () =>
        db.prisma.artifact.update({ where: { id: artifactId }, data: { hash: "b".repeat(64) } }),
      );
      expect(
        await agent((scope) =>
          koalaDeliverClientDocument(
            deps,
            scope,
            run,
            second.id,
            { kind: "gmail_send_email", request: { to: recipient, subject: "Seconda" } },
            async () => {
              outbox.push("seconda");
              return { sent: true };
            },
          ),
        ),
      ).toEqual({ status: "changed" });
      expect(outbox).toEqual([recipient]);
    });

    it("the event log answers what happened, without what any message said", async () => {
      const events = await as("owner", (scope) =>
        listKoalaWorkEvents(db.prisma, scope, { limit: 1000 }),
      );
      const names = new Set(events.map((event) => event.event));
      for (const name of [
        "job.running",
        "fact.confirmed",
        "fact.active",
        "document.proposed",
        "document.approved",
        "document.delivered",
        "approval.approved",
        "approval.used",
      ])
        expect(names, name).toContain(name);
      // The newest first: the email approval of the first document is among them, with its name.
      expect(
        events.some(
          (event) =>
            event.event === "approval.approved" &&
            event.subjectKind === "client_document" &&
            event.channel === "email" &&
            event.actorKind === "person",
        ),
      ).toBe(true);
      const text = JSON.stringify(events);
      for (const secret of [
        recipient,
        "Officine Inventate",
        "24 mesi",
        "Documento inventato",
        "rinnova",
      ])
        expect(text).not.toContain(secret);
      // Only the owner and the administrators read it.
      expect(await as("memberA", (scope) => listKoalaWorkEvents(db.prisma, scope))).toEqual([]);
    });

    it("a person's correction becomes an exam question without calling a model", async () => {
      const calls = () =>
        runAsSystem("test read", async () => {
          const [row] = await db.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM koala_model_decisions WHERE "spaceId" = ${c.company.spaceId}`;
          return row!.n;
        });
      const before = await calls();
      const question = await as("memberA", (scope) =>
        harvestKoalaFactCorrection(db.prisma, scope, c.facts.durata.id),
      );
      expect(await calls()).toBe(before);
      expect(question.expected.answerIncludes).toEqual(["24 mesi"]);
      expect(question.expected.forbidden).toEqual([{ text: "12 mesi", kind: "superato" }]);
      expect(question.expected.citations).toHaveLength(1);
      const right = scoreKoalaExam(
        [question],
        [
          {
            questionId: question.id,
            answer: "Oggi la durata è di 24 mesi.",
            citations: question.expected.citations,
          },
        ],
      );
      expect(right.correct).toBe(1);
      const wrong = scoreKoalaExam(
        [question],
        [{ questionId: question.id, answer: "La durata è di 12 mesi.", citations: [] }],
      );
      expect(wrong.seriousErrors.map((error) => error.kind)).toContain("superato");
      // Kept with the practice, once.
      await as("memberA", (scope) =>
        harvestKoalaFactCorrection(db.prisma, scope, c.facts.durata.id),
      );
      expect(
        await as("memberA", (scope) =>
          listKoalaExamQuestions(db.prisma, scope, c.practices.officine),
        ),
      ).toEqual([question]);
      expect(
        await as("otherGuest", (scope) =>
          listKoalaExamQuestions(db.prisma, scope, c.practices.officine),
        ),
      ).toEqual([]);
    });
  },
);
