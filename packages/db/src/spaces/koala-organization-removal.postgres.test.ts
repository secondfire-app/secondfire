import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { forgetRevokedMember, revokeOrganizationMember } from "./organization-members.js";
import { addSpaceMember, leaveOrganizationSpaces } from "./space-members.js";

const suite = process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

suite("Koala organization removal with a restricted PostgreSQL login", () => {
  let db: ReturnType<typeof createDb>;
  const organizationId = randomUUID();
  const spaceId = randomUUID();
  const manager = randomUUID();
  const departing = randomUUID();
  const colleague = randomUUID();
  const guest = randomUUID();
  const invitationId = randomUUID();
  const ref = { organizationId, userId: manager, memberUserId: departing };

  beforeAll(async () => {
    db = createDb(process.env.DATABASE_URL!);
    const system = asSystem(db.prisma);
    const createdAt = new Date();
    for (const id of [manager, departing, colleague, guest]) {
      await system.user.create({ data: { id, name: id, email: `${id}@example.test` } });
    }
    await system.organization.create({
      data: { id: organizationId, slug: organizationId, name: "Studio", createdAt },
    });
    await system.space.create({
      data: { id: organizationId, organizationId, isDefault: true, name: "Principale" },
    });
    await system.space.create({ data: { id: spaceId, organizationId, name: "Progetti" } });
    for (const [userId, role] of [
      [manager, "owner"],
      [departing, "member"],
      [colleague, "member"],
      [guest, "guest"],
    ] as const) {
      await system.member.create({
        data: { id: randomUUID(), organizationId, userId, role, createdAt },
      });
    }
    for (const [userId, role] of [
      [departing, "owner"],
      [guest, "member"],
    ] as const) {
      await system.spaceMember.create({
        data: { id: randomUUID(), spaceId, organizationId, userId, role, createdAt },
      });
    }
    await system.invitation.create({
      data: {
        id: invitationId,
        organizationId,
        inviterId: departing,
        email: "invitato@example.test",
        expiresAt: new Date(Date.now() + 60_000),
        status: "pending",
      },
    });
  });

  afterAll(async () => {
    if (!db) return;
    const system = asSystem(db.prisma);
    try {
      await system.organization.deleteMany({ where: { id: organizationId } });
      await system.user.deleteMany({
        where: { id: { in: [manager, departing, colleague, guest] } },
      });
    } finally {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  });

  it("refuses before any revocation, then hands the space to an existing full member", async () => {
    const system = asSystem(db.prisma);
    await expect(revokeOrganizationMember(system, ref)).rejects.toThrow(
      "nomina un altro proprietario",
    );
    await expect(
      system.member.findUnique({
        where: { organizationId_userId: { organizationId, userId: departing } },
      }),
    ).resolves.toMatchObject({ role: "member" });
    await expect(
      system.invitation.findUnique({ where: { id: invitationId } }),
    ).resolves.toMatchObject({ status: "pending" });
    await expect(
      system.spaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId: departing } } }),
    ).resolves.toMatchObject({ role: "owner" });
    await expect(system.spaceMember.count({ where: { spaceId, userId: manager } })).resolves.toBe(
      0,
    );

    await addSpaceMember(system, { spaceId, userId: departing, memberUserId: colleague });
    await revokeOrganizationMember(system, ref);
    await leaveOrganizationSpaces(
      system,
      { organizationId, userId: departing, removedBy: manager },
      async () => {},
    );
    await forgetRevokedMember(system, ref);
    await expect(
      system.spaceMember.findMany({ where: { spaceId }, select: { userId: true, role: true } }),
    ).resolves.toEqual(
      expect.arrayContaining([
        { userId: colleague, role: "owner" },
        { userId: guest, role: "member" },
      ]),
    );
    await expect(system.spaceMember.count({ where: { spaceId } })).resolves.toBe(2);
    await expect(
      system.member.count({ where: { organizationId, userId: departing } }),
    ).resolves.toBe(0);
    await expect(
      system.invitation.findUnique({ where: { id: invitationId } }),
    ).resolves.toMatchObject({ status: "canceled" });
  });
});
