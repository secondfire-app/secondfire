import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createThreadEvents, IsolationError, runAsTenant } from "@rakazo/db";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  process.env.KOALA_PILOT_VERIFY === "1" &&
  process.env.VERIFY_DATABASE === "1" &&
  runtimeUrl &&
  migrationUrl &&
  runtimeUrl !== migrationUrl;

describe.skipIf(!enabled)("Koala guest memory writes on PostgreSQL", () => {
  const suffix = randomUUID();
  const organizationId = `org-${suffix}`;
  const spaceId = `space-${suffix}`;
  const botId = `bot-${suffix}`;
  const actor = (role: string): Actor => ({
    spaceId,
    userId: `${role}-${suffix}`,
    email: `${role}-${suffix}@example.test`,
    isDeploymentOwner: false,
  });
  const guest = actor("guest");
  const insider = actor("owner");
  let app: ReturnType<typeof createDb>;
  let owner: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let memory: MarkdownMemoryStore;
  let router: ReturnType<typeof createRouter>;

  const as = (actor: Actor) => createRouterClient(router, { context: { actor } });
  const original = "Original note.";
  const changed = "Edited note.";
  const skill = { name: "Sample checklist", description: "A sample skill." };
  const skillDenied = {
    code: "FORBIDDEN",
    message: "Only internal Space members can edit skills.",
  };

  beforeEach(() => {
    vi.stubEnv("KOALA_PILOT", "1");
  });

  beforeAll(async () => {
    owner = createDb(migrationUrl!);
    app = createDb(runtimeUrl!);
    system = asSystem(owner.prisma);
    expect(
      await app.prisma.$queryRaw`
      SELECT NOT (rolsuper OR rolbypassrls) AND pg_has_role(session_user, 'rakazo_app', 'member')
        AS restricted FROM pg_roles WHERE rolname = session_user
    `,
    ).toEqual([{ restricted: true }]);
    memory = new MarkdownMemoryStore(app.prisma);
    router = createRouter({
      prisma: app.prisma,
      env: {},
      events: createThreadEvents(app.prisma),
      memory,
    } as unknown as RouterDeps);

    await system.organization.create({
      data: {
        id: organizationId,
        name: "Sample team",
        slug: organizationId,
        createdAt: new Date(),
      },
    });
    await system.space.create({ data: { id: spaceId, organizationId, name: "Sample space" } });
    for (const [person, role] of [
      [guest, "guest"],
      [insider, "owner"],
    ] as const) {
      const { userId, email } = person;
      const createdAt = new Date();
      await system.user.create({ data: { id: userId, email, name: role } });
      await system.member.create({
        data: { id: userId, userId, organizationId, role, createdAt },
      });
      await system.spaceMember.upsert({
        where: { spaceId_userId: { spaceId, userId } },
        create: {
          id: userId,
          spaceId,
          organizationId,
          userId,
          role: role === "guest" ? "member" : "owner",
          createdAt,
        },
        update: { role: role === "guest" ? "member" : "owner" },
      });
    }
    // The guest owns the bot, so the upstream reviewer's ownership check would allow them.
    await system.bot.create({
      data: { id: botId, spaceId, userId: guest.userId, name: "Sample bot", color: "#000" },
    });
  });

  afterAll(async () => {
    try {
      if (system) {
        await system.space.deleteMany({ where: { id: spaceId } });
        await system.organization.deleteMany({ where: { id: organizationId } });
        await system.user.deleteMany({ where: { id: { in: [guest.userId, insider.userId] } } });
      }
    } finally {
      await Promise.all([owner?.prisma.$disconnect(), app?.prisma.$disconnect()]);
      await Promise.all([owner?.pool.end(), app?.pool.end()]);
    }
  });

  async function note(path: string) {
    return runAsTenant(insider, () =>
      memory.commit(
        { scope: "bot", botId, path, content: original, expectedRevision: 0 },
        {
          ...insider,
          botId,
          operationId: "test",
          traceId: "test",
          signal: new AbortController().signal,
        },
      ),
    );
  }

  async function guestSkill(name: string) {
    return system.agentSkill.create({
      data: {
        ...skill,
        name,
        content: `---\nname: ${name}\ndescription: ${skill.description}\n---\n`,
        spaceId,
        userId: guest.userId,
        allSpaces: true,
      },
    });
  }

  it("memory.update is denied by row security", async () => {
    const doc = await note("update.md");
    const input = { documentId: doc.id, content: changed, expectedRevision: doc.revision };
    await expect(as(guest).memory.update(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).memory.update(input)).resolves.toMatchObject({ content: changed });
  });

  it("memory.remove is denied by row security", async () => {
    const doc = await note("remove.md");
    const input = { documentId: doc.id };
    await expect(as(guest).memory.remove(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).memory.remove(input)).resolves.toEqual({ ok: true });
  });

  it("memory.reviewSuggestion is denied by row security even for the bot's creator", async () => {
    const suggestion = await system.memorySuggestion.create({
      data: { spaceId, botId, proposerUserId: insider.userId, content: original },
    });
    const input = { suggestionId: suggestion.id, decision: "reject" as const };
    await expect(as(guest).memory.reviewSuggestion(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).memory.reviewSuggestion(input)).resolves.toEqual({ ok: true });
  });

  it("scratchpad.update is denied by row security", async () => {
    const pad = await as(insider).scratchpad.create({ botId, title: original });
    const input = { itemId: pad.id, title: changed };
    await expect(as(guest).scratchpad.update(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).scratchpad.update(input)).resolves.toMatchObject({ title: changed });
  });

  it("scratchpad.remove is denied by row security", async () => {
    const pad = await as(insider).scratchpad.create({ botId, title: original });
    const input = { itemId: pad.id };
    await expect(as(guest).scratchpad.remove(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).scratchpad.remove(input)).resolves.toEqual({ ok: true });
  });

  it("agentSkills.create denies guests and allows insiders", async () => {
    await expect(as(guest).agentSkills.create(skill)).rejects.toMatchObject(skillDenied);
    await expect(as(insider).agentSkills.create(skill)).resolves.toMatchObject(skill);
  });

  it("agentSkills.update denies guests even for their own skill", async () => {
    const { id } = await guestSkill("sample-update");
    await expect(
      as(guest).agentSkills.update({ skillId: id, description: changed }),
    ).rejects.toMatchObject(skillDenied);
    await expect(as(guest).agentSkills.get({ skillId: id })).resolves.toMatchObject({
      description: skill.description,
    });
    const own = await as(insider).agentSkills.create({ ...skill, name: "sample-insider-update" });
    await expect(
      as(insider).agentSkills.update({ skillId: own.id, description: changed }),
    ).resolves.toMatchObject({ description: changed });
  });

  it("agentSkills.remove denies guests even for their own skill", async () => {
    const { id } = await guestSkill("sample-remove");
    await expect(as(guest).agentSkills.remove({ skillId: id })).rejects.toMatchObject(skillDenied);
    await expect(as(guest).agentSkills.get({ skillId: id })).resolves.toMatchObject({ id });
    const own = await as(insider).agentSkills.create({ ...skill, name: "sample-insider-remove" });
    await expect(as(insider).agentSkills.remove({ skillId: own.id })).resolves.toEqual({
      ok: true,
    });
  });
});
