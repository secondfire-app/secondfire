import { afterAll, describe, expect, it } from "vitest";
import { PHONE_CALL_INPUT, phoneCallFixture, postgresOnly } from "../phone-call.test-support.js";
import { blockedNumbers, changeBlock } from "./blocked-numbers.js";
import { blockedCall } from "./store.js";

describe.runIf(postgresOnly)("Space phone blocks", () => {
  const db = phoneCallFixture();
  afterAll(() => db.close());
  const add = { action: "add", name: "Test", number: "+1 415 555 0100" } as const;
  const remove = { action: "remove", origin: "manual", number: PHONE_CALL_INPUT.to } as const;
  it.each(["owner", "admin", "member", "guest"])("checks %s on every operation", async (role) => {
    const actor = await db.seed(),
      other = await db.seed();
    await db.fixture(async () => {
      const { spaceId, userId } = actor;
      const { organizationId } = await db.prisma.space.findUniqueOrThrow({
        where: { id: spaceId },
      });
      const createdAt = new Date();
      await db.prisma.member.create({
        data: {
          id: userId,
          userId,
          organizationId,
          role: role === "guest" ? "guest" : "member",
          createdAt,
        },
      });
      await db.prisma.spaceMember.create({
        data: {
          id: userId,
          userId,
          spaceId,
          organizationId,
          role: role === "guest" ? "member" : role,
          createdAt,
        },
      });
      expect(await blockedNumbers(db.prisma, { spaceId, userId: other.userId })).toBeNull();
      if (role === "member" || role === "guest") {
        expect(await blockedNumbers(db.prisma, actor)).toEqual(
          role === "guest" ? null : { manage: false, rows: [] },
        );
        for (const input of [add, remove])
          await expect(changeBlock(db.prisma, actor, input)).rejects.toThrow();
        return;
      }
      const scheduled = db.service().calls;
      expect(await changeBlock(db.prisma, actor, add)).toBe("changed");
      expect(await db.place(scheduled, actor)).toMatchObject({
        error: expect.stringContaining("blocked"),
      });
      expect(await changeBlock(db.prisma, actor, { ...add, number: remove.number })).toBe(
        "unchanged",
      );
      expect(await blockedNumbers(db.prisma, actor)).toMatchObject({
        manage: true,
        rows: [{ name: "Test", number: remove.number, origin: "manual" }],
      });
      expect(await blockedCall(db.prisma, other.spaceId, remove.number)).toBeUndefined();
      expect(await blockedCall(db.prisma, spaceId, remove.number)).toHaveProperty("error");
      expect(await changeBlock(db.prisma, actor, { ...remove, origin: "caller" })).toBe(
        "unchanged",
      );
      expect(await changeBlock(db.prisma, actor, remove)).toBe("changed");
      expect(await changeBlock(db.prisma, actor, remove)).toBe("unchanged");
      expect(await blockedCall(db.prisma, spaceId, remove.number)).toBeUndefined();
    });
  });
});
