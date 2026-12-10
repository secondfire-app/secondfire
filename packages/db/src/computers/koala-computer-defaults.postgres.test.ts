import { randomUUID } from "node:crypto";
import type { ComputerMode } from "@rakazo/contracts";
import { COMPUTER_LIMIT_REACHED, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRepos } from "../bots/bot-repository.js";
import { createDb } from "../database/client.js";
import { runAsSystem, runAsTenant } from "../database/row-security.js";
import {
  assertCanChooseBotComputer,
  readComputerDefault,
  saveComputerDefault,
} from "./koala-computer-defaults.js";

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
