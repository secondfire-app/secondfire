import { createRouterClient } from "@orpc/server";
import { koalaApprovalFixture } from "@rakazo/adapters/koala-approvals-test-support";
import {
  createDb,
  createThreadEvents,
  proposeKoalaLesson,
  proposeKoalaProcedure,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Koala fork, memoria fase 5, on PostgreSQL with the restricted login, through the real router:
 * the «Approvazioni» calls. A request answered from the app resumes the run; a proposed
 * procedure is approved and rolled back by the owner, not by a person without the role; a
 * lesson for everyone stays proposed with its reason; the event log is the owner's only.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala collaboration calls on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    const jobs = { enqueue: vi.fn(async () => undefined), enqueueIn: vi.fn(async () => undefined) };
    const rpc = (person: KoalaPracticePerson, tenant = company) =>
      createRouterClient(
        createRouter({
          organizationSharingReady: true,
          prisma: db.prisma,
          events: createThreadEvents(db.prisma),
          jobs,
          env: {},
        } as unknown as RouterDeps),
        { context: { actor: koalaPracticeActor(tenant, person), sessionId: "approvazioni" } },
      );

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      company = await seedKoalaPracticeCompany(db.prisma, "schermate");
    });
    afterAll(async () => {
      await db?.pool.end();
    });

    it("lists the requests waiting for the owner and answers one from the app", async () => {
      const fixture = koalaApprovalFixture(db.prisma, company);
      const action = await fixture.waitingAction({ to: "cliente@example.test" });
      const { requests } = await rpc("owner").koalaApprovals.pending({});
      const request = requests.find((row) => row.id === action.pendingId);
      expect(request).toMatchObject({ kind: "gmail_send_email", agent: { id: company.botId } });
      // Someone else sees none of the owner's requests and cannot answer them.
      expect((await rpc("memberA").koalaApprovals.pending({})).requests).toEqual([]);
      expect(
        await rpc("memberA").koalaApprovals.answer({
          pendingId: action.pendingId,
          decision: "allow",
        }),
      ).toEqual({ result: "not_allowed" });
      expect(
        await rpc("owner").koalaApprovals.answer({
          pendingId: action.pendingId,
          decision: "allow",
        }),
      ).toEqual({ result: "answered" });
      expect(await fixture.state(action)).toMatchObject({ run: "queued", effect: "approved" });
      const { approvals } = await rpc("owner").koalaApprovals.recent({});
      expect(approvals.find((approval) => approval.subjectId === action.effectId)).toMatchObject({
        channel: "app",
        decision: "approved",
      });
    });

    it("approves a proposed procedure with its diff, and goes back to the earlier version", async () => {
      const skill = await runAsTenant(
        { spaceId: company.spaceId, userId: company.people.owner },
        () =>
          db.prisma.agentSkill.create({
            data: {
              spaceId: company.spaceId,
              userId: company.people.owner,
              name: "solleciti",
              description: "Solleciti",
              content: "Primo testo.",
              source: "user",
            },
          }),
      );
      const proposal = await runAsTenant(
        { spaceId: company.spaceId, userId: company.people.owner, workPractices: [] },
        () =>
          proposeKoalaProcedure(
            db.prisma,
            { spaceId: company.spaceId, userId: company.people.owner },
            {
              skillId: skill.id,
              name: "solleciti",
              description: "Solleciti",
              content: "Secondo testo.",
              change: "update",
            },
          ),
      );
      const listed = await rpc("owner").koalaProcedures.proposals({});
      expect(listed.canDecide).toBe(true);
      expect(listed.proposals).toEqual([
        expect.objectContaining({
          proposal: expect.objectContaining({
            id: proposal,
            origin: "agent",
            content: "Secondo testo.",
          }),
          active: expect.objectContaining({
            content: "Primo testo.",
            approverName: expect.any(String),
          }),
        }),
      ]);
      expect((await rpc("memberA").koalaProcedures.proposals({})).canDecide).toBe(false);
      await expect(
        rpc("memberA").koalaProcedures.decide({ versionId: proposal, approve: true }),
      ).rejects.toThrow();
      expect(
        await rpc("owner").koalaProcedures.decide({ versionId: proposal, approve: true }),
      ).toEqual({
        status: "active",
      });
      const { versions } = await rpc("owner").koalaProcedures.versions({ lineageId: skill.id });
      const first = versions.find((version) => version.version === 1)!;
      expect(await rpc("owner").koalaProcedures.restore({ versionId: first.id })).toEqual({
        status: "active",
      });
      const now = await runAsSystem("test read", () =>
        db.prisma.agentSkill.findUniqueOrThrow({
          where: { id: skill.id },
          select: { content: true },
        }),
      );
      expect(now.content).toBe("Primo testo.");
    });

    it("uses the organization role to offer and accept a shared procedure decision", async () => {
      const tenant = await seedKoalaPracticeCompany(db.prisma, "schermate-condivise");
      await runAsSystem("test fixture: separate organization and space roles", async () => {
        await db.prisma.member.updateMany({
          where: { organizationId: tenant.organizationId, userId: tenant.people.memberB },
          data: { role: "admin" },
        });
        await db.prisma.member.updateMany({
          where: { organizationId: tenant.organizationId, userId: tenant.people.owner },
          data: { role: "member" },
        });
      });
      const actor = koalaPracticeActor(tenant, "memberA");
      const id = await runAsTenant(actor, () =>
        proposeKoalaProcedure(db.prisma, actor, {
          name: "condivisa",
          description: "Procedura inventata",
          content: "Testo da approvare.",
          change: "create",
          organization: true,
        }),
      );
      for (const [person, allowed] of [
        ["memberA", false],
        ["memberB", true],
      ] as const) {
        const { proposals } = await rpc(person, tenant).koalaProcedures.proposals({});
        expect(proposals.find(({ proposal }) => proposal.id === id)?.canDecide).toBe(allowed);
      }
      const hidden = await rpc("owner", tenant).koalaProcedures.proposals({});
      expect(hidden.proposals.some(({ proposal }) => proposal.id === id)).toBe(false);
      await expect(
        rpc("owner", tenant).koalaProcedures.decide({ versionId: id, approve: true }),
      ).rejects.toThrow();
      expect(
        await rpc("memberB", tenant).koalaProcedures.decide({ versionId: id, approve: true }),
      ).toEqual({
        status: "active",
      });
    });

    it("keeps a lesson for everyone proposed with its reason, and the log for the owner", async () => {
      const lesson = await runAsTenant(
        { spaceId: company.spaceId, userId: company.people.owner },
        () =>
          proposeKoalaLesson(
            db.prisma,
            { spaceId: company.spaceId, userId: company.people.owner },
            {
              text: "Rispondi con il valore in vigore e cita la fonte.",
              origin: "person",
            },
          ),
      );
      const confirmed = await rpc("owner").koalaLessons.confirm({ lessonId: lesson.id });
      expect(confirmed.status).toBe("proposed");
      expect(confirmed.reasons[0]).toContain("Esame non disponibile");
      const listed = (await rpc("owner").koalaLessons.list({})).lessons.find(
        (row) => row.id === lesson.id,
      );
      expect(listed).toMatchObject({ status: "proposed", examPassed: false });
      const log = await rpc("owner").koalaWorkEvents.list({});
      expect(log.allowed).toBe(true);
      expect(log.events.map((event) => event.event)).toEqual(
        expect.arrayContaining(["approval.approved"]),
      );
      expect(await rpc("memberA").koalaWorkEvents.list({})).toEqual({ allowed: false, events: [] });
      expect((await rpc("owner").koalaOutcomes.list({})).outcomes).toEqual([]);
    });
  },
);
