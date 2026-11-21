import { randomUUID } from "node:crypto";
import { buildSkillMd } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  createDb,
  decideKoalaProcedure,
  listKoalaProcedureProposals,
  listKoalaProcedureVersions,
  proposeKoalaProcedure,
  recordKoalaApproval,
  restoreKoalaProcedureVersion,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { claimApprovedEffect } from "./approvals/approval-effect.js";
import { skillDeleteFromTool, skillUpdateFromTool } from "./tools/skill-tools.js";

/**
 * Koala fork, memoria fase 5 blocco B, on PostgreSQL with the restricted login: every change to
 * a procedure is a version; the active one is what the owner or an administrator approved by
 * name; an agent or outside content only proposes; an earlier version comes back; the history
 * says who changed what.
 */
async function approvedAgentAction(
  prisma: PrismaClient,
  company: KoalaPracticeCompany,
  person: KoalaPracticePerson,
  kind: string,
  request: Record<string, unknown>,
): Promise<{ runId: string; effectId: string }> {
  const userId = company.people[person];
  const { runId, effectId } = await runAsSystem("test fixture: an agent action", async () => {
    const base = {
      spaceId: company.spaceId,
      botId: company.botId,
      threadId: company.threadId,
      userId,
    };
    const task = await prisma.task.create({
      data: { ...base, prompt: "Invented", status: "running" },
    });
    const run = await prisma.run.create({
      data: { ...base, taskId: task.id, status: "running", trigger: "user_message" },
    });
    const effect = await prisma.externalEffect.create({
      data: {
        spaceId: company.spaceId,
        runId: run.id,
        kind,
        idempotencyKey: `koala-procedure-${randomUUID()}`,
        status: "intended",
        request: request as never,
      },
    });
    return { runId: run.id, effectId: effect.id };
  });
  // The person the run works for approves the card, by name.
  await runAsTenant({ spaceId: company.spaceId, userId }, () =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE external_effects SET status = 'approved' WHERE id = ${effectId}`;
      await recordKoalaApproval(tx, {
        spaceId: company.spaceId,
        subjectKind: "action",
        subjectId: effectId,
        subjectVersion: "-",
        decision: "approved",
        channel: "chat",
      });
    }),
  );
  // The worker starts it: the approval is used.
  expect(await runAsSystem("worker", () => claimApprovedEffect(prisma, effectId))).toBe(true);
  return { runId, effectId };
}

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala procedures with versions on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    let skillId: string;
    const scope = (person: KoalaPracticePerson) => ({
      spaceId: company.spaceId,
      userId: company.people[person],
    });
    const as = <T>(person: KoalaPracticePerson, work: () => Promise<T>) =>
      runAsTenant(scope(person), work);
    // The agent's run, as the worker runs it: for that person, with the practices of its work.
    const agent = <T>(person: KoalaPracticePerson, work: () => Promise<T>) =>
      runAsTenant({ ...scope(person), workPractices: [] }, work);
    const skill = () =>
      runAsSystem("test read", () =>
        db.prisma.agentSkill.findUniqueOrThrow({
          where: { id: skillId },
          select: { content: true },
        }),
      );
    const versions = () =>
      as("owner", () => listKoalaProcedureVersions(db.prisma, scope("owner"), skillId));
    const body = (text: string) =>
      buildSkillMd({ name: "solleciti", description: "Solleciti inventati", body: text });

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      company = await seedKoalaPracticeCompany(db.prisma, "procedure");
      await runAsSystem("test fixture: names", async () => {
        await db.prisma.user.update({
          where: { id: company.people.owner },
          data: { name: "Titolare Procedure" },
        });
      });
      // The owner writes a procedure: version 1, approved by their own name.
      skillId = (
        await as("owner", () =>
          db.prisma.agentSkill.create({
            data: {
              spaceId: company.spaceId,
              userId: company.people.owner,
              name: "solleciti",
              description: "Solleciti inventati",
              content: body("Primo testo inventato."),
              source: "user",
            },
          }),
        )
      ).id;
    });
    afterAll(async () => {
      await db?.pool.end();
    });

    it("records the owner's change as the active version, approved by name", async () => {
      const [first] = await versions();
      expect(first).toMatchObject({
        version: 1,
        change: "create",
        status: "active",
        origin: "person",
        byUserId: company.people.owner,
        approverName: "Titolare Procedure",
        approvalChannel: "app",
      });
    });

    it("an agent without a manager's approval only proposes; the procedure stays as it was", async () => {
      const before = (await skill()).content;
      const result = await agent("owner", () =>
        skillUpdateFromTool(
          db.prisma,
          scope("owner"),
          { skillId, body: "Testo scritto dopo una email esterna." },
          undefined,
          { botId: company.botId, runId: undefined },
        ),
      );
      expect(result).toMatchObject({ ok: true, proposed: true });
      expect((await skill()).content).toBe(before);
      // Written straight to the table, the change is refused too.
      await expect(
        agent("owner", () =>
          db.prisma.agentSkill.update({
            where: { id: skillId },
            data: { content: body("Scorciatoia.") },
          }),
        ),
      ).rejects.toThrow(/approval of the owner or an administrator/);
      // So is a removal.
      expect(
        await agent("owner", () =>
          skillDeleteFromTool(db.prisma, scope("owner"), { skillId }, { botId: company.botId }),
        ),
      ).toMatchObject({ ok: true, proposed: true });
      const proposals = await as("owner", () =>
        listKoalaProcedureProposals(db.prisma, scope("owner")),
      );
      expect(proposals.map((proposal) => proposal.change).sort()).toEqual(["delete", "update"]);
      expect(proposals.every((proposal) => proposal.origin === "agent")).toBe(true);
      // The owner rejects both, by name; nothing changes.
      for (const proposal of proposals)
        expect(
          await as("owner", () => decideKoalaProcedure(db.prisma, proposal.id, false, "email")),
        ).toBe("rejected");
      expect((await skill()).content).toBe(before);
    });

    it("a member's change waits for the owner; an agent proposes even after the owner approved the action", async () => {
      // A company person's own procedure: they cannot make it active, the owner can.
      await expect(
        as("memberA", () =>
          db.prisma.agentSkill.create({
            data: {
              spaceId: company.spaceId,
              userId: company.people.memberA,
              name: "note-cliente",
              description: "Note inventate",
              content: buildSkillMd({
                name: "note-cliente",
                description: "Note inventate",
                body: "x",
              }),
              source: "user",
            },
          }),
        ),
      ).rejects.toThrow(/approval of the owner or an administrator/);
      const proposal = await as("memberA", () =>
        proposeKoalaProcedure(db.prisma, scope("memberA"), {
          name: "note-cliente",
          description: "Note inventate",
          content: buildSkillMd({ name: "note-cliente", description: "Note inventate", body: "x" }),
          change: "create",
        }),
      );
      await expect(
        as("memberA", () => decideKoalaProcedure(db.prisma, proposal, true, "chat")),
      ).rejects.toThrow(/Non permesso/);
      expect(
        await as("owner", () => decideKoalaProcedure(db.prisma, proposal, true, "whatsapp")),
      ).toBe("active");
      const created = await runAsSystem("test read", () =>
        db.prisma.agentSkill.findUniqueOrThrow({ where: { id: proposal } }),
      );
      expect(created.userId).toBe(company.people.memberA);
      // The agent changes the owner's procedure after the owner approved that action by name.
      const action = await approvedAgentAction(db.prisma, company, "owner", "skill_update", {
        skillId,
        body: "Secondo testo approvato.",
      });
      // Decided by chi guida on 19/11: even then the agent only proposes; the owner approves
      // the proposal, by name, from whichever channel.
      const result = await agent("owner", () =>
        skillUpdateFromTool(
          db.prisma,
          scope("owner"),
          { skillId, body: "Secondo testo approvato." },
          undefined,
          { botId: company.botId, runId: action.runId },
        ),
      );
      expect(result).toMatchObject({ ok: true, proposed: true });
      expect((await skill()).content).not.toContain("Secondo testo approvato.");
      expect(
        await as("owner", () =>
          decideKoalaProcedure(
            db.prisma,
            String((result as { versionId: string }).versionId),
            true,
            "chat",
          ),
        ),
      ).toBe("active");
      expect((await skill()).content).toContain("Secondo testo approvato.");
      const [latest] = await versions();
      expect(latest).toMatchObject({
        change: "update",
        status: "active",
        origin: "agent",
        runId: action.runId,
        decidedByUserId: company.people.owner,
        approverName: "Titolare Procedure",
        approvalChannel: "chat",
      });
    });

    it("goes back to an earlier version, and the history says who changed what", async () => {
      const all = await versions();
      const first = all.find((version) => version.version === 1)!;
      expect(
        await as("owner", () => restoreKoalaProcedureVersion(db.prisma, first.id, "app")),
      ).toBe("active");
      expect((await skill()).content).toContain("Primo testo inventato.");
      const history = await versions();
      expect(history[0]).toMatchObject({
        change: "restore",
        status: "active",
        basedOnId: first.id,
        approverName: "Titolare Procedure",
      });
      expect(history.filter((version) => version.status === "active")).toHaveLength(1);
      expect(history.map((version) => version.status)).toEqual(
        expect.arrayContaining(["superseded", "rejected"]),
      );
      // Only the owner or an administrator restores.
      await expect(
        as("memberA", () => restoreKoalaProcedureVersion(db.prisma, first.id, "app")),
      ).rejects.toThrow(/Non permesso/);
    });
  },
);
