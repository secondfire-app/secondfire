import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRouterClient } from "@orpc/server";
import {
  LocalAgentHomeStore,
  listAgentSkillRecords,
  previewPluginInstall,
  skillCreateFromTool,
  skillDeleteFromTool,
  skillReadFromTool,
  skillUpdateFromTool,
} from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { agentImportSelection } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createOrganizationForUser,
  createRepos,
  createThreadEvents,
  createThreadMessage,
  IsolationError,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { MarkdownMemoryStore } from "@secondfire/memory";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountImportDeps } from "../account/account-import.js";
import { importAccount } from "../account/account-import.js";
import {
  buildArchive,
  chunked,
  exportFiles,
  manifestFor,
} from "../account/account-import.test-support.js";
import { requireLocalSpaceMemory } from "../cli/space-transfer/secondfire-memory-transfer.js";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  (process.env.SECONDFIRE_PILOT_VERIFY ?? process.env.KOALA_PILOT_VERIFY) === "1" &&
  process.env.VERIFY_DATABASE === "1" &&
  runtimeUrl &&
  migrationUrl &&
  runtimeUrl !== migrationUrl;

describe.skipIf(!enabled)("Koala guest memory and skill access on PostgreSQL", () => {
  const suffix = randomUUID();
  const organizationId = `org-${suffix}`;
  const spaceId = `space-${suffix}`;
  const secondSpaceId = `other-${suffix}`;
  const botId = `bot-${suffix}`;
  const actor = (role: string): Actor => ({
    spaceId,
    userId: `${role}-${suffix}`,
    email: `${role}-${suffix}@example.test`,
    isDeploymentOwner: false,
  });
  const guest = actor("guest");
  const insider = actor("member");
  let app: ReturnType<typeof createDb>;
  let owner: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let memory: MarkdownMemoryStore;
  let router: ReturnType<typeof createRouter>;
  let dataDir: string;

  const as = (actor: Actor) => createRouterClient(router, { context: { actor } });
  const original = "Original note.";
  const changed = "Edited note.";
  const skill = { name: "Sample checklist", description: "A sample skill." };
  const skillFile = "---\nname: plugin-checklist\ndescription: A sample skill.\n---\n\nCheck it.\n";
  const pluginSource = "https://github.com/example/plugin";
  const fetcher = async () => ({
    resolvedSha: "a".repeat(40),
    files: [
      { path: ".cursor-plugin/plugin.json", content: '{"name":"example-plugin"}' },
      { path: "skills/checklist/SKILL.md", content: skillFile },
    ],
  });
  const skillDenied = {
    code: "FORBIDDEN",
    message: "Only internal Space members can edit skills.",
  };

  beforeEach(() => {
    vi.stubEnv("KOALA_PILOT", "1");
  });
  afterEach(() => vi.unstubAllEnvs());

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
    dataDir = await mkdtemp(path.join(tmpdir(), "koala-skill-test-"));
    router = createRouter({
      prisma: app.prisma,
      env: { defaultProvider: "fake", defaultModel: "fake-model", sandboxProvider: "fake" },
      events: createThreadEvents(app.prisma),
      jobs: { enqueue: async () => {} },
      memory,
      home: new LocalAgentHomeStore(dataDir),
      dataDir,
      pluginRepoFetcher: fetcher,
    } as unknown as RouterDeps);

    await system.organization.create({
      data: {
        id: organizationId,
        name: "Sample team",
        slug: organizationId,
        createdAt: new Date(),
      },
    });
    // A live organization needs a default Space, which guests cannot enter.
    await system.space.create({
      data: { id: `home-${suffix}`, organizationId, name: "Home", isDefault: true },
    });
    await system.space.create({ data: { id: spaceId, organizationId, name: "Sample space" } });
    await system.space.create({
      data: { id: secondSpaceId, organizationId, name: "Another sample space" },
    });
    for (const [person, role] of [
      [guest, "guest"],
      [insider, "member"],
    ] as const) {
      const { userId, email } = person;
      const createdAt = new Date();
      await system.user.create({ data: { id: userId, email, name: role } });
      await system.member.create({
        data: { id: userId, userId, organizationId, role, createdAt },
      });
      for (const id of [spaceId, secondSpaceId]) {
        await system.spaceMember.upsert({
          where: { spaceId_userId: { spaceId: id, userId } },
          create: {
            id: `${id}-${userId}`,
            spaceId: id,
            organizationId,
            userId,
            role: "member",
            createdAt,
          },
          update: { role: "member" },
        });
      }
    }
    // The guest owns the bot, so the upstream reviewer's ownership check would allow them.
    await system.bot.create({
      data: { id: botId, spaceId, userId: guest.userId, name: "Sample bot", color: "#000" },
    });
  });

  afterAll(async () => {
    try {
      if (system) {
        await system.space.deleteMany({ where: { organizationId } });
        await system.organization.deleteMany({ where: { id: organizationId } });
        await system.user.deleteMany({ where: { id: { in: [guest.userId, insider.userId] } } });
      }
    } finally {
      await Promise.all([owner?.prisma.$disconnect(), app?.prisma.$disconnect()]);
      await Promise.all([owner?.pool.end(), app?.pool.end()]);
      if (dataDir) await rm(dataDir, { recursive: true, force: true });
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

  async function savedSkill(person: Actor, name: string, allSpaces = true) {
    return system.agentSkill.create({
      data: {
        ...skill,
        name,
        content: `---\nname: ${name}\ndescription: ${skill.description}\n---\n`,
        spaceId: person.spaceId,
        userId: person.userId,
        allSpaces,
      },
    });
  }

  it("reports the membership's skill creation capability from me", async () => {
    await expect(as(guest).me()).resolves.toMatchObject({ canCreateSkills: false });
    await expect(as(insider).me()).resolves.toMatchObject({ canCreateSkills: true });

    vi.stubEnv("KOALA_PILOT", "0");
    await expect(as(insider).me()).resolves.not.toHaveProperty("canCreateSkills");
  });

  it("memory.update is denied by row security", async () => {
    const doc = await note("update.md");
    const input = { documentId: doc.id, content: changed, expectedRevision: doc.revision };
    await expect(as(guest).memory.update(input)).rejects.toBeInstanceOf(IsolationError);
    await expect(as(insider).memory.update(input)).resolves.toMatchObject({ content: changed });
  });

  it("keeps a marked chat readable while denying Markdown export and hiding search results", async () => {
    const bot = await runAsTenant(insider, () =>
      createRepos(app.prisma).createBot(insider, {
        name: "Fixture scout",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      }),
    );
    const text = "Invented juniper invoice";
    await createThreadMessage(system, {
      threadId: bot.threadId,
      role: "bot",
      botId: bot.id,
      blocks: [{ kind: "text", text }],
    });
    const client = as(insider);
    await expect(client.threads.exportMarkdown({ botId: bot.id })).resolves.toMatchObject({
      markdown: expect.stringContaining(text),
    });
    await expect(client.search.query({ q: "juniper" })).resolves.toMatchObject({
      hits: [expect.objectContaining({ kind: "message", snippet: expect.stringContaining(text) })],
    });
    await runAsSystem(
      "mark the PostgreSQL test thread",
      () =>
        app.prisma
          .$executeRaw`INSERT INTO secondfire_restricted_memory_threads (thread_id) VALUES (${bot.threadId})`,
    );
    await expect(client.threads.exportMarkdown({ botId: bot.id })).rejects.toMatchObject({
      kind: "FORBIDDEN",
      code: "KOALA_PERMISSION_REFUSED",
    });
    await expect(client.search.query({ q: "juniper" })).resolves.toEqual({ hits: [] });
    await expect(client.threads.messages({ botId: bot.id })).resolves.toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({ blocks: [{ kind: "text", text }] }),
      ]),
    });
    const transfer = await owner.pool.connect();
    try {
      await expect(requireLocalSpaceMemory(transfer, [spaceId])).rejects.toThrow(
        "These Spaces contain threads protected by organization memory.",
      );
    } finally {
      transfer.release();
    }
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
    const memberBot = await system.bot.create({
      data: { spaceId, userId: insider.userId, name: "Member bot", color: "#000" },
    });
    const reviewable = await system.memorySuggestion.create({
      data: { spaceId, botId: memberBot.id, proposerUserId: guest.userId, content: original },
    });
    await expect(
      as(insider).memory.reviewSuggestion({ ...input, suggestionId: reviewable.id }),
    ).resolves.toEqual({ ok: true });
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

  it("uses personal skills only in Spaces where their owner is an insider", async () => {
    const home = await createOrganizationForUser(system, {
      userId: guest.userId,
      name: "Sample home",
    });
    const homeClient = as({ ...guest, spaceId: home.defaultSpaceId });
    const spec = { ...skill, name: "home-checklist", body: "Count the blue tiles." };
    try {
      const personal = await homeClient.agentSkills.create(spec);
      await expect(homeClient.agentSkills.get({ skillId: personal.id })).resolves.toMatchObject({
        id: personal.id,
      });
      const internal = await as(insider).agentSkills.create(spec);
      const { id: threadId } = await system.thread.create({
        data: { spaceId, botId, userId: guest.userId },
      });
      const prompt = `Follow @${spec.name}.`;
      const routine = await system.routine.create({
        data: {
          spaceId,
          botId,
          threadId,
          userId: guest.userId,
          name: spec.name,
          prompt,
          crons: [],
        },
      });

      for (const [person, own, allowed] of [
        [guest, personal, false],
        [insider, internal, true],
      ] as const) {
        const client = as(person);
        const list = await client.agentSkills.list();
        expect(list.some(({ id }) => id === own.id)).toBe(allowed);
        for (const lookup of [{ skillId: own.id }, { name: own.name }]) {
          const result = client.agentSkills.get(lookup);
          if (allowed) await expect(result).resolves.toMatchObject({ id: own.id });
          else await expect(result).rejects.toBeInstanceOf(IsolationError);
        }

        const { runId } = await client.routines.testRun({ routineId: routine.id });
        const { routineRunIds } = await client.threads.sendWithRoutines({
          botId,
          clientNonce: "personal-skill",
          routineIds: [routine.id],
        });
        expect(routineRunIds).toHaveLength(1);
        for (const id of [runId, routineRunIds[0]!]) {
          const run = await system.run.findUniqueOrThrow({
            where: { id },
            include: { task: true },
          });
          if (allowed) expect(run.task.prompt).toContain(spec.body);
          else expect(run.task.prompt).toBe(prompt);
        }

        await runAsTenant(person, async () => {
          const catalog = await listAgentSkillRecords(app.prisma, person);
          expect(catalog.some(({ id }) => id === own.id)).toBe(allowed);
          await expect(
            skillReadFromTool(app.prisma, person, { skillId: own.id }),
          ).resolves.toMatchObject(
            allowed
              ? { content: expect.stringContaining(spec.body) }
              : { error: "Skill not found." },
          );
        });
      }
    } finally {
      await system.organization.delete({ where: { id: home.id } });
    }
  });

  it("agentSkills.update denies guests even for their own skill", async () => {
    const { id } = await savedSkill(guest, "sample-update");
    await expect(
      as(guest).agentSkills.update({ skillId: id, description: changed }),
    ).rejects.toMatchObject(skillDenied);
    await expect(system.agentSkill.findUnique({ where: { id } })).resolves.toMatchObject({
      description: skill.description,
    });
    const own = await as(insider).agentSkills.create({ ...skill, name: "sample-insider-update" });
    await expect(
      as(insider).agentSkills.update({ skillId: own.id, description: changed }),
    ).resolves.toMatchObject({ description: changed });
  });

  it("agentSkills.remove denies guests even for their own skill", async () => {
    const { id } = await savedSkill(guest, "sample-remove");
    await expect(as(guest).agentSkills.remove({ skillId: id })).rejects.toMatchObject(skillDenied);
    await expect(system.agentSkill.count({ where: { id } })).resolves.toBe(1);
    const own = await as(insider).agentSkills.create({ ...skill, name: "sample-insider-remove" });
    await expect(as(insider).agentSkills.remove({ skillId: own.id })).resolves.toEqual({
      ok: true,
    });
  });

  it("denies skill tool writes and lets a member create, edit and delete", async () => {
    const input = { ...skill, name: "tool-checklist", body: "Check it." };
    const existing = await savedSkill(guest, "guest-tool-checklist");
    const prisma = app.prisma;
    await expect(skillCreateFromTool(prisma, guest, input)).rejects.toMatchObject(skillDenied);
    await expect(
      skillUpdateFromTool(prisma, guest, { skillId: existing.id, description: changed }),
    ).rejects.toMatchObject(skillDenied);
    await expect(
      skillDeleteFromTool(prisma, guest, { skillId: existing.id }),
    ).rejects.toMatchObject(skillDenied);
    await expect(
      system.agentSkill.findUnique({ where: { id: existing.id } }),
    ).resolves.toMatchObject({ description: skill.description });
    await runAsTenant(insider, async () => {
      const made = await skillCreateFromTool(prisma, insider, input);
      expect(made).toMatchObject({ ok: true, name: input.name });
      const skillId = String(made.id);
      await expect(
        skillUpdateFromTool(prisma, insider, { skillId, description: changed }),
      ).resolves.toMatchObject({ ok: true, description: changed });
      await expect(skillDeleteFromTool(prisma, insider, { skillId })).resolves.toMatchObject({
        ok: true,
      });
    });
  });

  it("guards installing and removing a skill capability", async () => {
    const input = {
      kind: "skill" as const,
      name: "Sample install",
      source: "https://skills.example.test/checklist",
      config: {},
    };
    await expect(as(guest).capabilities.install(input)).rejects.toMatchObject(skillDenied);
    const install = await as(insider).capabilities.install(input);
    expect(install.kind).toBe("skill");
    const old = await system.capabilityInstall.create({
      data: { ...input, spaceId, userId: guest.userId },
    });
    await expect(as(guest).capabilities.remove({ id: old.id })).rejects.toMatchObject(skillDenied);
    await expect(as(insider).capabilities.remove({ id: install.id })).resolves.toEqual({
      ok: true,
    });
  });

  it("guards taught skills when the bot's creator deletes the bot", async () => {
    for (const person of [guest, insider]) {
      const bot = await system.bot.create({
        data: { spaceId, userId: person.userId, name: "Checklist bot", color: "#000" },
      });
      const taught = await system.taughtSkill.create({
        data: {
          spaceId,
          botId: bot.id,
          userId: person.userId,
          name: "Shared checklist",
          goal: "Check the list",
          status: "saved",
        },
      });
      const remove = () => as(person).bots.remove({ botId: bot.id, deleteMemories: true });
      if (person === guest) {
        await expect(remove()).rejects.toMatchObject(skillDenied);
        await expect(system.taughtSkill.count({ where: { id: taught.id } })).resolves.toBe(1);
        await system.taughtSkill.delete({ where: { id: taught.id } });
      }
      await expect(remove()).resolves.toMatchObject({ ok: true });
      await expect(system.taughtSkill.count({ where: { id: taught.id } })).resolves.toBe(0);
    }
  });

  it("guards installing and removing a plugin with skills", async () => {
    const plugin = await previewPluginInstall({ source: pluginSource, fetcher });
    const input = {
      kind: "plugin" as const,
      name: "Sample plugin",
      source: pluginSource,
      pluginDigest: plugin.digest,
      config: {},
    };
    await expect(as(guest).capabilities.install(input)).rejects.toMatchObject(skillDenied);
    const installed = await as(insider).capabilities.install(input);
    const old = await system.capabilityInstall.create({
      data: {
        kind: "plugin",
        name: input.name,
        source: installed.source,
        digest: plugin.digest,
        spaceId,
        userId: guest.userId,
        version: plugin.resolvedSha,
        config: { parts: ["skills", "connector"] },
      },
    });
    const own = await savedSkill(guest, "guest-plugin-skill");
    await system.agentSkill.update({
      where: { id: own.id },
      data: { source: "plugin", installId: old.id },
    });
    await expect(as(guest).capabilities.remove({ id: old.id })).rejects.toMatchObject(skillDenied);
    await expect(
      as(guest).capabilities.pluginParts({ id: old.id, parts: ["connector"] }),
    ).rejects.toMatchObject(skillDenied);
    await expect(
      as(guest).capabilities.pluginParts({ id: old.id, parts: [] }),
    ).rejects.toMatchObject(skillDenied);
    await expect(as(insider).agentSkills.list()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "plugin-checklist", installId: installed.id }),
      ]),
    );
    await expect(as(insider).capabilities.remove({ id: installed.id })).resolves.toEqual({
      ok: true,
    });
  });

  it("guards adding the skills part to an existing plugin", async () => {
    const plugin = await previewPluginInstall({ source: pluginSource, fetcher });
    for (const person of [guest, insider]) {
      const { id } = await system.capabilityInstall.create({
        data: {
          spaceId,
          userId: person.userId,
          kind: "plugin",
          source: pluginSource,
          name: "Sample plugin",
          digest: plugin.digest,
          version: plugin.resolvedSha,
          config: { parts: ["connector"] },
        },
      });
      const add = as(person).capabilities.pluginParts({ id, parts: ["connector", "skills"] });
      if (person === guest) {
        await expect(add).rejects.toMatchObject(skillDenied);
        await expect(system.agentSkill.count({ where: { installId: id } })).resolves.toBe(0);
      } else {
        await expect(add).resolves.toMatchObject({ install: { id } });
        await expect(system.agentSkill.count({ where: { installId: id } })).resolves.toBe(1);
        await expect(
          as(person).capabilities.pluginParts({ id, parts: ["connector"] }),
        ).resolves.toMatchObject({ install: { id } });
        await expect(system.agentSkill.count({ where: { installId: id } })).resolves.toBe(0);
      }
      await system.capabilityInstall.delete({ where: { id } });
    }
  });

  it("guards changing where a skill is available", async () => {
    const denied = await savedSkill(guest, "guest-set-skill");
    const allowed = await savedSkill(insider, "member-set-skill");
    const availability = { allSpaces: false, spaceIds: [spaceId, secondSpaceId] };
    await expect(
      as(guest).availability.set({ ...availability, kind: "skill", id: denied.id }),
    ).rejects.toMatchObject(skillDenied);
    await expect(
      as(insider).availability.set({ ...availability, kind: "skill", id: allowed.id }),
    ).resolves.toMatchObject(availability);
  });

  it("guards adding and omitting a skill in a Space's availability choices", async () => {
    for (const person of [guest, insider]) {
      const old = await savedSkill({ ...person, spaceId: secondSpaceId }, "choice-skill", false);
      const client = as(person);
      const add = client.availability.chooseForSpace({
        spaceId,
        items: [{ kind: "skill", id: old.id }],
      });
      if (person === guest) {
        await expect(add).rejects.toMatchObject(skillDenied);
        await system.agentSkill.update({ where: { id: old.id }, data: { allSpaces: true } });
        await expect(
          client.availability.chooseForSpace({ spaceId, items: [] }),
        ).rejects.toMatchObject(skillDenied);
        await expect(
          system.agentSkill.findUnique({ where: { id: old.id } }),
        ).resolves.toMatchObject({ allSpaces: true });
      } else {
        await expect(add).resolves.toEqual({ ok: true });
        await expect(client.agentSkills.get({ skillId: old.id })).resolves.toMatchObject({
          id: old.id,
        });
        await expect(client.availability.chooseForSpace({ spaceId, items: [] })).resolves.toEqual({
          ok: true,
        });
        await expect(client.agentSkills.get({ skillId: old.id })).rejects.toBeInstanceOf(
          IsolationError,
        );
      }
    }
  });

  it("guards availability changes made through a plugin with skills", async () => {
    const availability = { allSpaces: false, spaceIds: [spaceId, secondSpaceId] };
    for (const person of [guest, insider]) {
      const { id } = await system.capabilityInstall.create({
        data: {
          kind: "plugin",
          name: "Sample plugin",
          source: pluginSource,
          spaceId,
          userId: person.userId,
        },
      });
      const linked = await savedSkill(person, "plugin-set-skill", false);
      await system.agentSkill.update({
        where: { id: linked.id },
        data: { installId: id, source: "plugin" },
      });
      const client = as(person);
      const choose = { spaceId: secondSpaceId, items: [{ kind: "install" as const, id }] };
      const set = { ...availability, kind: "install" as const, id };
      if (person === guest) {
        await expect(client.availability.chooseForSpace(choose)).rejects.toMatchObject(skillDenied);
        await expect(client.availability.set(set)).rejects.toMatchObject(skillDenied);
      } else {
        await expect(client.availability.chooseForSpace(choose)).resolves.toEqual({ ok: true });
        await expect(client.availability.set(set)).resolves.toMatchObject(availability);
        await expect(
          as({ ...person, spaceId: secondSpaceId }).agentSkills.get({ skillId: linked.id }),
        ).resolves.toMatchObject({ id: linked.id });
      }
    }
  });

  const importFiles = [
    { path: "IDENTITY.md", content: "Name: Imported checklist\n" },
    { path: "skills/checklist/SKILL.md", content: skillFile },
  ];

  it("rejects a guest's selected import skills and permits agent-only imports", async () => {
    const client = as(guest);
    const plan = await client.bots.importPreview({ files: importFiles });
    const selection = agentImportSelection(plan, {
      unchecked: new Set(),
      destinations: {},
      modelUsable: false,
    });
    expect(selection.skills).toHaveLength(1);
    const input = { files: importFiles, name: "Guest import", selection };
    await expect(client.bots.importCreate(input)).rejects.toMatchObject(skillDenied);
    await expect(
      system.bot.count({ where: { name: input.name, userId: guest.userId } }),
    ).resolves.toBe(0);
    await expect(
      client.bots.importCreate({ ...input, selection: { ...selection, skills: [] } }),
    ).resolves.toMatchObject({ name: input.name });
    await expect(
      as(insider).bots.importCreate({ ...input, name: "Member import" }),
    ).resolves.toMatchObject({ name: "Member import" });
  });

  it("rejects a guest's batch entry with skills and allows the same entry for a member", async () => {
    const files = importFiles.map((file) => ({
      ...file,
      content: file.content.replace("plugin-checklist", "batch-checklist"),
    }));
    const input = { agents: [{ files, importKey: "batch-test" }] };
    await expect(as(guest).bots.importMany(input)).resolves.toEqual([
      { error: skillDenied.message, data: { code: skillDenied.code } },
    ]);
    await expect(as(insider).bots.importMany(input)).resolves.toEqual([
      { bot: expect.objectContaining({ name: expect.stringContaining("Imported checklist") }) },
    ]);
  });

  it("guards creation from a template with new skills", async () => {
    const input = { templateId: "topic-watch", version: 1 };
    await expect(as(guest).bots.createFromTemplate(input)).rejects.toMatchObject(skillDenied);
    await expect(as(insider).bots.createFromTemplate(input)).resolves.toMatchObject({
      bot: { name: "Topic watch" },
    });
  });

  it("omits a guest's skill records when restoring an account archive into a new Space", async () => {
    const home = await createOrganizationForUser(system, {
      userId: guest.userId,
      name: "Sample home",
    });
    try {
      const source = { id: "archive-space", name: "Archived space" };
      const bytes = buildArchive(
        exportFiles(manifestFor([source]), [
          {
            id: source.id,
            records: [
              {
                type: "agent_skill",
                id: "archive-skill",
                name: "archive-checklist",
                description: skill.description,
                content: skillFile.replace("plugin-checklist", "archive-checklist"),
                files: null,
                createdAt: "2026-03-01T10:00:00.000Z",
              },
            ],
          },
        ]),
      );
      const deps = {
        prisma: app.prisma,
        dataDir,
        home: new LocalAgentHomeStore(dataDir),
        maxArtifactBytes: 1024,
      } as unknown as AccountImportDeps;
      const guestImport = await importAccount(deps, guest, chunked(bytes));
      expect(guestImport.spaces).toHaveLength(1);
      await expect(
        system.agentSkill.count({ where: { spaceId: guestImport.spaces[0]!.id } }),
      ).resolves.toBe(0);
      const memberImport = await importAccount(deps, insider, chunked(bytes));
      expect(memberImport.spaces).toHaveLength(1);
      await expect(
        system.agentSkill.findFirst({
          where: { spaceId: memberImport.spaces[0]!.id, userId: insider.userId },
        }),
      ).resolves.toMatchObject({ name: "archive-checklist" });
    } finally {
      await system.organization.delete({ where: { id: home.id } });
    }
  });

  it("hides private Space provider settings from a guest", async () => {
    const secret = await system.secret.create({
      data: { kind: "memory-provider", userId: insider.userId, spaceId, ciphertext: "test" },
    });
    const settings = { baseUrl: "http://127.0.0.1:8080" };
    await system.spaceMemoryConfig.create({
      data: {
        spaceId,
        userId: insider.userId,
        provider: "hindsight",
        secretId: secret.id,
        settings,
      },
    });
    await expect(as(guest).memory.providerConfig({ scope: "space" })).resolves.toMatchObject({
      provider: "hindsight",
      settings: {},
      connectionLabel: undefined,
    });
    await expect(as(guest).memory.providerConfig()).resolves.toMatchObject({ settings: {} });
    await expect(as(insider).memory.providerConfig({ scope: "space" })).resolves.toMatchObject({
      settings,
    });
  });
});
