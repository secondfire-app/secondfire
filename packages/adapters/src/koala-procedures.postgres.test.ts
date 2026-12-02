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
  withOriginalOrganizationSharing,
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
        withOriginalOrganizationSharing(true, () =>
          listKoalaProcedureProposals(db.prisma, scope("owner")),
        ),
      );
      expect(proposals.map((proposal) => proposal.change).sort()).toEqual(["delete", "update"]);
      expect(proposals.every((proposal) => proposal.origin === "agent")).toBe(true);
      const unrelated = await as("memberA", () =>
        listKoalaProcedureProposals(db.prisma, scope("memberA")),
      );
      expect(unrelated.map((proposal) => proposal.id)).not.toContain(proposals[0]!.id);
      expect(JSON.stringify(unrelated)).not.toContain("Testo scritto dopo una email esterna.");
      const historyForMember = await as("memberA", () =>
        listKoalaProcedureVersions(db.prisma, scope("memberA"), skillId),
      );
      expect(historyForMember.some((version) => proposals.some((p) => p.id === version.id))).toBe(
        false,
      );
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

/**
 * Koala fork, chiusura del giro 12 (02/12/2026): a procedure shared with the whole organization
 * (the original's organization skills, no space owns it) keeps the same rules. Its versions
 * belong to the organization; an owner or administrator of the organization approves in person;
 * an agent or a routine only proposes; an earlier version comes back; its people see the history.
 */
describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala procedures shared with the organization on PostgreSQL",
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
    const agent = <T>(person: KoalaPracticePerson, work: () => Promise<T>) =>
      runAsTenant({ ...scope(person), workPractices: [] }, work);
    const skill = (id = skillId) =>
      runAsSystem("test read", () => db.prisma.agentSkill.findUnique({ where: { id } }));
    const versions = (person: KoalaPracticePerson = "owner", lineage = skillId) =>
      withOriginalOrganizationSharing(true, () =>
        as(person, () => listKoalaProcedureVersions(db.prisma, scope(person), lineage)),
      );
    const body = (name: string, text: string) =>
      buildSkillMd({ name, description: "Procedura condivisa inventata", body: text });

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!);
      company = await seedKoalaPracticeCompany(db.prisma, "procedure-azienda");
      await runAsSystem("test fixture: names and roles", async () => {
        await db.prisma.user.update({
          where: { id: company.people.owner },
          data: { name: "Titolare Azienda" },
        });
        await db.prisma.member.updateMany({
          where: { organizationId: company.organizationId, userId: company.people.owner },
          data: { role: "owner" },
        });
      });
      // The owner of the organization writes a shared procedure, in person: version 1,
      // approved by their own name.
      skillId = (
        await as("owner", () =>
          db.prisma.agentSkill.create({
            data: {
              organizationId: company.organizationId,
              spaceId: null,
              userId: null,
              name: "accoglienza",
              description: "Procedura condivisa inventata",
              content: body("accoglienza", "Primo testo condiviso."),
              source: "user",
              allSpaces: false,
            },
          }),
        )
      ).id;
      await runAsSystem(
        "test fixture: assign this company skill to its readers and agent",
        async () => {
          await db.prisma
            .$executeRaw`INSERT INTO koala_level_resources VALUES(${company.spaceId},'skill',${skillId})`;
          await db.prisma
            .$executeRaw`INSERT INTO koala_level_grants VALUES(${company.spaceId},'skill',${skillId},'internal','*'),
          (${company.spaceId},'skill',${skillId},'agent',${company.botId})`;
        },
      );
    });
    afterAll(async () => {
      await db?.pool.end();
    });

    it("records the organization owner's change as the active version, seen by its people", async () => {
      const [first] = await versions();
      expect(first).toMatchObject({
        version: 1,
        change: "create",
        status: "active",
        origin: "person",
        organizationId: company.organizationId,
        byUserId: company.people.owner,
        approverName: "Titolare Azienda",
        approvalChannel: "app",
      });
      const row = await runAsSystem(
        "test read",
        () =>
          db.prisma.$queryRaw<Array<{ spaceId: string | null }>>`
          SELECT "spaceId" FROM koala_procedure_versions WHERE id = ${first!.id}`,
      );
      expect(row).toEqual([{ spaceId: null }]);
      // A person of the company reads the history; a guest does not.
      expect((await versions("memberA")).map((version) => version.id)).toEqual([first!.id]);
      expect(await versions("guest")).toEqual([]);
    });

    it("an agent or a member only proposes; only the organization's owner or administrator decides", async () => {
      // An agent working for the owner cannot change it, nor remove it.
      await expect(
        agent("owner", () =>
          db.prisma.agentSkill.update({
            where: { id: skillId },
            data: { content: body("accoglienza", "Scorciatoia.") },
          }),
        ),
      ).rejects.toThrow(/approval of the owner or an administrator/);
      await expect(
        agent("owner", () => db.prisma.agentSkill.delete({ where: { id: skillId } })),
      ).rejects.toThrow(/approval of the owner or an administrator/);
      // It proposes instead: the proposal belongs to the organization.
      const proposal = await agent("owner", () =>
        proposeKoalaProcedure(db.prisma, scope("owner"), {
          skillId,
          name: "accoglienza",
          description: "Procedura condivisa inventata",
          content: body("accoglienza", "Secondo testo proposto."),
          files: { "passi.txt": "Passi approvati insieme al testo." },
          change: "update",
          botId: company.botId,
        }),
      );
      const waiting = await as("owner", () =>
        withOriginalOrganizationSharing(true, () =>
          listKoalaProcedureProposals(db.prisma, scope("owner")),
        ),
      );
      expect(waiting).toEqual([
        expect.objectContaining({
          id: proposal,
          organizationId: company.organizationId,
          origin: "agent",
          status: "proposed",
        }),
      ]);
      expect((await skill())?.content).toContain("Primo testo condiviso.");
      expect((await versions())[0]?.files).toEqual({
        "passi.txt": "Passi approvati insieme al testo.",
      });
      expect((await skill())?.files).toBeNull();
      // A grant to read the published skill does not reveal a pending proposal with no source run.
      const publishedOnly = await versions("memberA");
      expect(publishedOnly.some((v) => v.id === proposal)).toBe(false);
      expect(JSON.stringify(publishedOnly)).not.toContain("Passi approvati insieme al testo.");
      await expect(
        as("memberA", () => decideKoalaProcedure(db.prisma, proposal, true, "chat")),
      ).rejects.toThrow(/Non permesso/);
      await expect(
        as("guest", () => decideKoalaProcedure(db.prisma, proposal, true, "chat")),
      ).rejects.toThrow(/Non permesso/);
      // Nor an agent working for the owner.
      await expect(
        agent("owner", () => decideKoalaProcedure(db.prisma, proposal, true, "chat")),
      ).rejects.toThrow(/Non permesso/);
      expect(
        await as("owner", () => decideKoalaProcedure(db.prisma, proposal, true, "whatsapp")),
      ).toBe("active");
      expect((await skill())?.content).toContain("Secondo testo proposto.");
      const [latest] = await versions();
      expect(latest).toMatchObject({
        id: proposal,
        files: { "passi.txt": "Passi approvati insieme al testo." },
        change: "update",
        status: "active",
        origin: "agent",
        organizationId: company.organizationId,
        decidedByUserId: company.people.owner,
        approverName: "Titolare Azienda",
        approvalChannel: "whatsapp",
      });
    });

    it("keeps the active attachment snapshot when a proposal is stale or refused", async () => {
      const current = await skill();
      const change = {
        skillId,
        name: current!.name,
        description: current!.description,
        content: current!.content,
        change: "update" as const,
        files: { "passi.txt": "Prima proposta" },
      };
      const rejected = await agent("owner", () =>
        proposeKoalaProcedure(db.prisma, scope("owner"), change),
      );
      await as("owner", () => decideKoalaProcedure(db.prisma, rejected, false));
      expect((await skill())?.files).toEqual(current!.files);
      const stale = await agent("owner", () =>
        proposeKoalaProcedure(db.prisma, scope("owner"), change),
      );
      await as("owner", () =>
        db.prisma.agentSkill.update({
          where: { id: skillId },
          data: { files: { "nuovo.txt": "Ultime istruzioni approvate" } },
        }),
      );
      const [saved] = await versions();
      expect(saved).toMatchObject({
        content: current!.content,
        files: { "nuovo.txt": "Ultime istruzioni approvate" },
        status: "active",
        approverName: "Titolare Azienda",
      });
      await expect(as("owner", () => decideKoalaProcedure(db.prisma, stale, true))).rejects.toThrow(
        "La procedura è cambiata",
      );
      expect((await skill())?.files).toEqual(saved!.files);
      await as("owner", () => decideKoalaProcedure(db.prisma, stale, false));
    });

    it("keeps a shared procedure unchanged when the agent tools propose an edit or a removal", async () =>
      withOriginalOrganizationSharing(true, async () => {
        const before = await skill();
        const actor = scope("memberA");
        const source = { botId: company.botId };
        const edited = await agent("memberA", () =>
          skillUpdateFromTool(
            db.prisma,
            actor,
            { skillId, body: "Proposta dello strumento." },
            undefined,
            source,
          ),
        );
        const removed = await agent("memberA", () =>
          skillDeleteFromTool(db.prisma, actor, { skillId }, source),
        );
        for (const result of [edited, removed]) {
          expect(result).toMatchObject({ ok: true, proposed: true, versionId: expect.any(String) });
          expect(
            await as("owner", () =>
              decideKoalaProcedure(db.prisma, String(result.versionId), false, "app"),
            ),
          ).toBe("rejected");
        }
        expect(await skill()).toEqual(before);
      }));

    it("a proposed new shared procedure becomes the organization's when the owner approves it", async () => {
      const content = body("chiusura-mese", "Testo inventato.");
      const proposal = await agent("memberA", () =>
        proposeKoalaProcedure(db.prisma, scope("memberA"), {
          name: "chiusura-mese",
          description: "Procedura condivisa inventata",
          content,
          change: "create",
          organization: true,
        }),
      );
      expect(await skill(proposal)).toBeNull();
      expect(await as("owner", () => decideKoalaProcedure(db.prisma, proposal, true, "app"))).toBe(
        "active",
      );
      expect(await skill(proposal)).toMatchObject({
        organizationId: company.organizationId,
        spaceId: null,
        userId: null,
        content,
      });
      // The owner removes it in person: the history keeps the removal.
      await as("owner", () => db.prisma.agentSkill.delete({ where: { id: proposal } }));
      expect(await skill(proposal)).toBeNull();
      expect((await versions("owner", proposal)).map((version) => version.status)).toEqual([
        "retired",
        "superseded",
      ]);
    });

    it("goes back to an earlier version; only the organization's owner or administrator restores", async () => {
      const first = (await versions()).find((version) => version.version === 1)!;
      await expect(
        as("memberA", () => restoreKoalaProcedureVersion(db.prisma, first.id, "app")),
      ).rejects.toThrow(/Non permesso/);
      expect(
        await as("owner", () => restoreKoalaProcedureVersion(db.prisma, first.id, "app")),
      ).toBe("active");
      expect((await skill())?.content).toContain("Primo testo condiviso.");
      const history = await versions();
      expect(history[0]).toMatchObject({
        change: "restore",
        status: "active",
        basedOnId: first.id,
        organizationId: company.organizationId,
        approverName: "Titolare Azienda",
      });
      expect(history.filter((version) => version.status === "active")).toHaveLength(1);
    });
  },
);
