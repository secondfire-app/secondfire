import { randomUUID } from "node:crypto";
import type { ComputerMode } from "@secondfire/contracts";
import { COMPUTER_LIMIT_REACHED, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@secondfire/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createRepos } from "../bots/bot-repository.js";
import { createDb } from "../database/client.js";
import { runAsSystem, runAsTenant } from "../database/row-security.js";
import {
  assertCanChooseBotComputer,
  computerModeForDuplicate,
  readComputerDefault,
  saveComputerDefault,
} from "./secondfire-computer-defaults.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("Koala computer defaults", () => {
  const suffix = randomUUID();
  const organizationId = `defaults-${suffix}`;
  const mainSpace = `main-${suffix}`;
  const otherSpace = `other-${suffix}`;
  const roles = ["owner", "admin", "member", "guest"] as const;
  const person = (role: (typeof roles)[number], spaceId = mainSpace) => ({
    userId: `${role}-${suffix}`,
    spaceId,
    email: `${role}-${suffix}@example.test`,
    isDeploymentOwner: false,
  });
  let db: ReturnType<typeof createDb>;

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    await runAsSystem("seed computer default test data", async () => {
      await db.prisma.organization.create({
        data: { id: organizationId, name: "Defaults", slug: organizationId, createdAt: new Date() },
      });
      await db.prisma.space.createMany({
        data: [mainSpace, otherSpace].map((id) => ({ id, organizationId, name: "Space" })),
      });
      for (const role of roles) {
        const { userId, email } = person(role);
        await db.prisma.user.create({
          data: { id: userId, name: role, email, emailVerified: true },
        });
        await db.prisma.member.create({
          data: { id: userId, organizationId, userId, role, createdAt: new Date() },
        });
        for (const spaceId of [mainSpace, otherSpace]) {
          await db.prisma.spaceMember.upsert({
            where: { spaceId_userId: { spaceId, userId } },
            create: {
              id: `${spaceId}-${userId}`,
              organizationId,
              spaceId,
              userId,
              role: role === "owner" ? "owner" : "member",
              createdAt: new Date(),
            },
            update: {},
          });
        }
      }
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  afterAll(async () => {
    if (!db) return;
    await runAsSystem("remove computer default test data", async () => {
      await db.prisma.organization.deleteMany({ where: { id: organizationId } });
      await db.prisma.user.deleteMany({
        where: { id: { in: roles.map((role) => person(role).userId) } },
      });
    });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  function create(actor: ReturnType<typeof person>, name: string, computerMode?: ComputerMode) {
    return runAsTenant(actor, () =>
      createRepos(db.prisma).createBot(actor, {
        name,
        description: "",
        instructions: "",
        notifyOnFinish: true,
        computerMode,
      }),
    );
  }

  const computerId = (id: string) =>
    runAsSystem(
      "inspect test bot computer",
      async () =>
        (await db.prisma.bot.findUniqueOrThrow({ where: { id }, select: { computerId: true } }))
          .computerId,
    );

  it("uses explicit, space, organization and server defaults in that order", async () => {
    vi.stubEnv("COMPUTER_DEFAULT_MODE", "team");
    const owner = person("owner");
    const admin = person("admin");
    const initial = await create(owner, "Before");
    const initialComputer = await computerId(initial.id);
    expect(initial.computerMode).toBe("team");

    await saveComputerDefault(db.prisma, owner, "organization", "dedicated");
    const first = await create(owner, "Private one");
    const second = await create(admin, "Private two");
    expect(first.computerMode).toBe("dedicated");
    expect(second.computerMode).toBe("dedicated");
    expect(await computerId(first.id)).not.toBe(await computerId(second.id));

    await saveComputerDefault(db.prisma, admin, "space", "team");
    const shared = await create(admin, "Space overrides organization");
    expect(shared.computerMode).toBe("team");
    expect(await computerId(shared.id)).toBe(initialComputer);
    expect((await create(owner, "Explicit private", "dedicated")).computerMode).toBe("dedicated");
    expect((await create(person("owner", otherSpace), "Other space")).computerMode).toBe(
      "dedicated",
    );
    expect(await computerId(initial.id)).toBe(initialComputer);

    await saveComputerDefault(db.prisma, admin, "space", null);
    await expect(
      runAsTenant(admin, () => readComputerDefault(db.prisma, admin, "space")),
    ).resolves.toEqual({ mode: null, inheritedMode: "dedicated" });
    await saveComputerDefault(db.prisma, admin, "organization", null);
    expect((await create(admin, "Server fallback")).computerMode).toBe("team");
  });

  it("gives defaults to managers and preserves regular members' bot choices", async () => {
    for (const role of ["member", "guest"] as const) {
      const actor = person(role);
      for (const scope of ["space", "organization"] as const) {
        await expect(
          runAsTenant(actor, () => readComputerDefault(db.prisma, actor, scope)),
        ).resolves.toBeNull();
        await expect(
          saveComputerDefault(db.prisma, actor, scope, "dedicated"),
        ).rejects.toMatchObject({ kind: "FORBIDDEN" });
      }
    }
    const member = person("member");
    const guest = person("guest");
    await expect(
      runAsTenant(member, () => assertCanChooseBotComputer(db.prisma, member)),
    ).resolves.toBeUndefined();
    await expect(
      runAsTenant(guest, () => assertCanChooseBotComputer(db.prisma, guest)),
    ).rejects.toMatchObject({ code: GUEST_COMPUTER_CHOICE_FORBIDDEN });
    expect((await create(guest, "Guest follows default")).computerMode).toBe("team");
  });

  it("ignores an explicit or copied mode for guests and uses the space default", async () => {
    const owner = person("owner");
    const guest = person("guest");
    await saveComputerDefault(db.prisma, owner, "space", "team");
    try {
      const modeFor = (actor: typeof guest) =>
        runAsTenant(actor, () =>
          computerModeForDuplicate(db.prisma, actor, { scope: "dedicated" }),
        );
      await expect(modeFor(owner)).resolves.toBe("dedicated");
      expect((await create(guest, "Guest copy", await modeFor(guest))).computerMode).toBe("team");
    } finally {
      await saveComputerDefault(db.prisma, owner, "space", null);
    }
  });

  it("isolates raw reads and writes by space for the runtime login", async () => {
    const owner = person("owner");
    await saveComputerDefault(db.prisma, owner, "organization", "team");
    await saveComputerDefault(db.prisma, owner, "space", "dedicated");
    try {
      const other = person("member", otherSpace);
      const read = () => db.prisma.$queryRaw<{ mode: string }[]>`
        SELECT mode FROM secondfire_bot_computer_defaults
        WHERE organization_id = ${organizationId} OR space_id = ${mainSpace}
      `;
      await expect(runAsTenant(other, read)).resolves.toEqual([{ mode: "team" }]);
      await expect(read()).resolves.toEqual([]);
      await expect(
        runAsTenant(
          owner,
          () => db.prisma.$executeRaw`
        UPDATE secondfire_bot_computer_defaults SET mode = 'team' WHERE space_id = ${mainSpace}
      `,
        ),
      ).resolves.toBe(0);
      await expect(
        runAsTenant(
          other,
          () => db.prisma.$executeRaw`
        INSERT INTO secondfire_bot_computer_defaults (space_id, mode) VALUES (${otherSpace}, 'team')
      `,
        ),
      ).rejects.toThrow("row-level security");
    } finally {
      await saveComputerDefault(db.prisma, owner, "space", null);
      await saveComputerDefault(db.prisma, owner, "organization", null);
    }
  });

  it("lets an organization owner manage an active space and excludes inactive memberships", async () => {
    const owner = person("owner");
    const admin = person("admin");
    await runAsSystem("set space role for test", () =>
      db.prisma.spaceMember.update({
        where: { spaceId_userId: { spaceId: mainSpace, userId: owner.userId } },
        data: { role: "member" },
      }),
    );
    const pause = (pausedAt: Date | null) =>
      runAsSystem("set pause state for test", () =>
        db.prisma.space.update({ where: { id: mainSpace }, data: { pausedAt } }),
      );
    const deactivate = (deactivatedAt: Date | null) =>
      runAsSystem("set account state for test", () =>
        db.prisma.user.update({ where: { id: admin.userId }, data: { deactivatedAt } }),
      );
    const expectExcluded = async (actor: typeof owner) => {
      for (const scope of ["space", "organization"] as const) {
        await expect(
          runAsTenant(actor, () => readComputerDefault(db.prisma, actor, scope)),
        ).resolves.toBeNull();
        await expect(saveComputerDefault(db.prisma, actor, scope, "team")).rejects.toMatchObject({
          kind: "FORBIDDEN",
        });
      }
    };
    await expect(
      saveComputerDefault(db.prisma, owner, "space", "dedicated"),
    ).resolves.toMatchObject({ changed: true });
    try {
      await pause(new Date());
      await expectExcluded(owner);
      await pause(null);
      await deactivate(new Date());
      await expectExcluded(admin);
    } finally {
      await pause(null);
      await deactivate(null);
      await saveComputerDefault(db.prisma, owner, "space", null);
      await runAsSystem("restore space role for test", () =>
        db.prisma.spaceMember.update({
          where: { spaceId_userId: { spaceId: mainSpace, userId: owner.userId } },
          data: { role: "owner" },
        }),
      );
    }
  });

  it("does not charge an idle team computer to the space owner", async () => {
    const owner = person("owner", otherSpace);
    const created = await create(owner, "Team before switch", "team");
    const teamId = await computerId(created.id);
    const repos = createRepos(db.prisma);
    await runAsTenant(owner, () => repos.setBotComputer(owner, created.id, "dedicated"));
    vi.stubEnv("SANDBOX_MAX_COMPUTERS_PER_USER", "1");
    const joined = await create(person("member", otherSpace), "Reuses idle team", "team");
    expect(await computerId(joined.id)).toBe(teamId);
  });

  it("refuses a new or reactivated private computer at the quota without changing the bot", async () => {
    const actor = person("member");
    const repos = createRepos(db.prisma);
    const first = await create(actor, "Switchable", "dedicated");
    const switchTo = (mode: ComputerMode) =>
      runAsTenant(actor, () => repos.setBotComputer(actor, first.id, mode));
    await switchTo("team");
    const teamId = await computerId(first.id);
    await create(actor, "Uses the private slot", "dedicated");
    vi.stubEnv("SANDBOX_MAX_COMPUTERS_PER_USER", "1");
    await expect(create(actor, "Over the cap", "dedicated")).rejects.toMatchObject({
      code: COMPUTER_LIMIT_REACHED,
    });
    await expect(switchTo("dedicated")).rejects.toMatchObject({ code: COMPUTER_LIMIT_REACHED });
    expect(await computerId(first.id)).toBe(teamId);
  });
});
