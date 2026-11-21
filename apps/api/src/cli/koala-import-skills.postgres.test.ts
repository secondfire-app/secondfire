import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { listAgentSkillRecords, skillReadFromTool } from "@rakazo/adapters";
import { asSystem, createDb, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = promisify(execFile);
const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const dbTests = databaseUrl ? describe : describe.skip;

const skillMd = (name: string, body: string) =>
  `---\nname: ${name}\ndescription: Prova di ${name}, con «virgolette».\n---\n\n${body}\n`;

dbTests("operator skill folder import (koala-import-skills)", { timeout: 120_000 }, () => {
  let db: ReturnType<typeof createDb>;
  let root: string;
  const suffix = randomUUID().slice(0, 8);
  const organizationId = `skill-import-org-${suffix}`;
  const owner = `skill-import-owner-${suffix}`;
  const mate = `skill-import-mate-${suffix}`;
  const outsider = `skill-import-out-${suffix}`;
  const space = `skill-import-space-${suffix}`;
  const other = `skill-import-other-${suffix}`;
  const email = (userId: string) => `${userId}@example.test`;
  const actor = (userId: string, spaceId = space) => ({
    userId,
    spaceId,
    email: email(userId),
    isDeploymentOwner: false,
  });
  const command = (...args: string[]) =>
    run(process.execPath, ["--import", "tsx", "apps/api/src/cli/koala-import-skills.ts", ...args], {
      env: process.env,
    });
  const failure = (...args: string[]) =>
    command(...args).then(
      () => {
        throw new Error("the command should have failed");
      },
      (error: { code: number; stderr: string }) => error,
    );
  const folder = async (name: string, body: string, files: Record<string, string> = {}) => {
    const path = join(root, name);
    await rm(path, { recursive: true, force: true });
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "SKILL.md"), skillMd(name, body));
    for (const [file, text] of Object.entries(files)) {
      await mkdir(join(path, file, ".."), { recursive: true });
      await writeFile(join(path, file), text);
    }
    return path;
  };

  beforeAll(async () => {
    db = createDb(databaseUrl!);
    root = await mkdtemp(join(tmpdir(), "koala-import-skills-"));
    const prisma = asSystem(db.prisma);
    await prisma.organization.create({
      data: { id: organizationId, name: "Import", slug: organizationId, createdAt: new Date() },
    });
    for (const userId of [owner, mate, outsider]) {
      await prisma.user.create({
        data: { id: userId, name: userId, email: email(userId), emailVerified: false },
      });
      await prisma.member.create({
        data: { id: `${userId}-m`, organizationId, userId, role: "member", createdAt: new Date() },
      });
    }
    for (const id of [space, other])
      await prisma.space.create({ data: { id, organizationId, name: id } });
    for (const [userId, spaceId, role] of [
      [owner, space, "owner"],
      [mate, space, "member"],
      [owner, other, "owner"],
    ] as const)
      await prisma.spaceMember.create({
        data: {
          id: `${userId}-${spaceId}`,
          organizationId,
          spaceId,
          userId,
          role,
          createdAt: new Date(),
        },
      });
  });
  afterAll(async () => {
    const prisma = asSystem(db.prisma);
    await prisma.securityEvent.deleteMany({ where: { userId: { in: [owner, mate, outsider] } } });
    await prisma.space.deleteMany({ where: { id: { in: [space, other] } } });
    await prisma.user.deleteMany({ where: { id: { in: [owner, mate, outsider] } } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await db.prisma.$disconnect();
    await db.pool.end();
    await rm(root, { recursive: true, force: true });
  });

  it("installs the member's own skills in that space only, with their files for skill_read", async () => {
    const metodo = await folder("grafica-metodo", "Usa `grafica-controllo-qualita`.");
    const qualita = await folder("grafica-controllo-qualita", "Leggi `cattura.mjs`.", {
      "cattura.mjs": "console.log('cattura');\n",
      "riferimenti/logo/koala.svg": "<svg viewBox='0 0 1 1'/>\n",
      ".DS_Store": "x",
    });

    const dry = await command("--dry-run", space, email(owner).toUpperCase(), metodo, qualita);
    expect(dry.stdout).toContain("would be created: grafica-metodo (0 files)");
    expect(await asSystem(db.prisma).agentSkill.count({ where: { userId: owner } })).toBe(0);

    const { stdout } = await command(space, email(owner), metodo, qualita);
    expect(stdout).toContain("created: grafica-metodo (0 files");
    expect(stdout).toContain("created: grafica-controllo-qualita (2 files");
    expect(stdout).toContain("hidden entries left out: .DS_Store");

    const rows = await asSystem(db.prisma).agentSkill.findMany({
      where: { userId: owner },
      include: { availableIn: true },
      orderBy: { name: "asc" },
    });
    expect(
      rows.map(({ name, spaceId, allSpaces, source, availableIn }) => ({
        name,
        spaceId,
        allSpaces,
        source,
        availableIn: availableIn.length,
      })),
    ).toEqual([
      {
        name: "grafica-controllo-qualita",
        spaceId: space,
        allSpaces: false,
        source: "user",
        availableIn: 0,
      },
      { name: "grafica-metodo", spaceId: space, allSpaces: false, source: "user", availableIn: 0 },
    ]);

    // What a run of the owner in this space offers, and what skill_read hands the agent.
    const catalog = await runAsTenant(actor(owner), () =>
      listAgentSkillRecords(db.prisma, { spaceId: space, userId: owner }),
    );
    expect(catalog.map((skill) => skill.name)).toEqual(
      expect.arrayContaining(["grafica-metodo", "grafica-controllo-qualita"]),
    );
    const read = await runAsTenant(actor(owner), () =>
      skillReadFromTool(
        db.prisma,
        { spaceId: space, userId: owner },
        {
          name: "grafica-controllo-qualita",
        },
      ),
    );
    expect(read).toMatchObject({
      name: "grafica-controllo-qualita",
      files: ["cattura.mjs", "riferimenti/logo/koala.svg"],
    });
    expect(String(read.content)).toContain("Leggi `cattura.mjs`.");
    const file = await runAsTenant(actor(owner), () =>
      skillReadFromTool(
        db.prisma,
        { spaceId: space, userId: owner },
        {
          name: "grafica-controllo-qualita",
          file: "cattura.mjs",
        },
      ),
    );
    expect(file).toEqual({
      name: "grafica-controllo-qualita",
      file: "cattura.mjs",
      content: "console.log('cattura');\n",
    });

    // Not another member's runs, not the owner's other space.
    for (const [userId, spaceId] of [
      [mate, space],
      [owner, other],
    ] as const) {
      const names = await runAsTenant(actor(userId, spaceId), () =>
        listAgentSkillRecords(db.prisma, { spaceId, userId }),
      );
      expect(names.map((skill) => skill.name)).not.toContain("grafica-metodo");
    }

    const versions = await asSystem(db.prisma).$queryRaw<
      Array<{ name: string; change: string; status: string; origin: string; owner: string }>
    >`SELECT name, change, status, origin, "ownerUserId" AS owner FROM koala_procedure_versions
      WHERE "spaceId" = ${space} ORDER BY name`;
    expect(versions).toEqual([
      {
        name: "grafica-controllo-qualita",
        change: "create",
        status: "active",
        origin: "system",
        owner,
      },
      { name: "grafica-metodo", change: "create", status: "active", origin: "system", owner },
    ]);
    const events = await asSystem(db.prisma).securityEvent.findMany({
      where: { userId: owner, type: "agent_skill.imported" },
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.metadata).toMatchObject({ by: "operator" });
  });

  it("replaces text and files of the same skill, keeps its id, and skips an identical folder", async () => {
    const before = await asSystem(db.prisma).agentSkill.findFirstOrThrow({
      where: { userId: owner, name: "grafica-controllo-qualita" },
    });
    const qualita = await folder("grafica-controllo-qualita", "Versione due.", {
      "cattura.mjs": "console.log('due');\n",
    });
    const metodo = await folder("grafica-metodo", "Usa `grafica-controllo-qualita`.");
    const { stdout } = await command(space, email(owner), qualita, metodo);
    expect(stdout).toContain("updated: grafica-controllo-qualita (1 files");
    expect(stdout).toContain("unchanged: grafica-metodo");
    const after = await asSystem(db.prisma).agentSkill.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(after.content).toContain("Versione due.");
    expect(after.files).toEqual({ "cattura.mjs": "console.log('due');\n" });
    const versions = await asSystem(db.prisma).$queryRaw<Array<{ change: string; status: string }>>`
      SELECT change, status FROM koala_procedure_versions WHERE "lineageId" = ${before.id}
      ORDER BY version`;
    expect(versions).toEqual([
      { change: "create", status: "superseded" },
      { change: "update", status: "active" },
    ]);
  });

  it("refuses a person outside the space, a built-in name and a name shared from elsewhere", async () => {
    const metodo = await folder("grafica-metodo", "Usa `grafica-controllo-qualita`.");
    const outside = await failure(space, email(outsider), metodo);
    expect(outside.code).toBe(1);
    expect(outside.stderr).toContain("not a member of the space");

    const builtin = await failure(space, email(owner), await folder("Interrogate", "No."));
    expect(builtin.stderr).toContain('"Interrogate" is the name of a built-in skill');

    const shared = await folder("condivisa", "Vale ovunque.");
    await asSystem(db.prisma).agentSkill.create({
      data: {
        spaceId: other,
        userId: owner,
        name: "condivisa",
        description: "d",
        content: skillMd("condivisa", "x"),
        source: "user",
        allSpaces: true,
      },
    });
    const clash = await failure(space, email(owner), shared);
    expect(clash.stderr).toContain('A skill named "condivisa" is already available here');

    const broken = join(root, "senza-skill");
    await mkdir(broken, { recursive: true });
    const missing = await failure(space, email(owner), broken);
    expect(missing.stderr).toContain("SKILL.md is missing");
    expect((await failure(space)).code).toBe(2);
  });
});
