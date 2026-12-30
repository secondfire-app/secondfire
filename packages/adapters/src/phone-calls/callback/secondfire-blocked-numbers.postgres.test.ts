import { withLease } from "@secondfire/db";
import { afterAll, describe, expect, it } from "vitest";
import { PHONE_CALL_INPUT, phoneCallFixture, postgresOnly } from "../phone-call.test-support.js";
import { PHONE_CALL_LEASE_MS, phoneCallLeaseKey } from "../phone-call-recovery.js";
import { blockedNumbers, changeBlock, showPhoneBlocks } from "./blocked-numbers.js";
import { blockedCall, callbackStore } from "./store.js";

describe.runIf(postgresOnly)("Space phone blocks", () => {
  const db = phoneCallFixture();
  afterAll(() => db.close());
  const add = { action: "add", name: "Test", number: "+1 415 555 0100" } as const;
  const initial = {
    version: "00000000-0000-4000-8000-000000000000",
    action: "remove",
    origin: "manual",
    number: PHONE_CALL_INPUT.to,
  } as const;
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
      const remove = { ...initial, version: String(initial.version) };
      expect(await blockedNumbers(db.prisma, { spaceId, userId: other.userId })).toBeNull();
      if (role === "member" || role === "guest") {
        expect(await blockedNumbers(db.prisma, actor)).toEqual(
          role === "guest"
            ? null
            : { manage: false, spaceName: "Call tests", rows: [], checks: [] },
        );
        for (const input of [add, remove])
          await expect(changeBlock(db.prisma, actor, input)).rejects.toThrow();
        return;
      }
      expect(await showPhoneBlocks(db.prisma, actor, false)).toBe(false);
      expect(await showPhoneBlocks(db.prisma, actor, true)).toBe(true);
      expect(await changeBlock(db.prisma, actor, { ...add, number: "4155550100" })).toBe("prefix");
      const scheduled = db.service().calls;
      expect(await changeBlock(db.prisma, actor, add)).toBe("changed");
      expect(await showPhoneBlocks(db.prisma, actor, false)).toBe(true);
      remove.version = (await blockedNumbers(db.prisma, actor))!.rows[0]!.version;
      expect(await db.place(scheduled, actor)).toMatchObject({
        error: expect.stringContaining("blocked"),
      });
      expect(await changeBlock(db.prisma, actor, { ...add, number: remove.number })).toBe(
        "duplicate",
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
      expect(await changeBlock(db.prisma, actor, add)).toBe("changed");
      expect(await changeBlock(db.prisma, actor, remove)).toBe("unchanged");
      expect(await changeBlock(db.prisma, actor, { ...add, number: "0044 20 7946 0000" })).toBe(
        "changed",
      );
      expect((await blockedNumbers(db.prisma, actor))!.rows[0]?.display).toBe("+44 20 7946 0000");
      const audit = await db.prisma.auditEvent.findMany({
        where: { spaceId, action: { in: ["phone.blocked", "phone.unblocked"] } },
      });
      expect(audit).toHaveLength(4);
      for (const row of audit)
        expect(row).toMatchObject({ actorId: userId, metadata: { origin: "manual" } });
      expect(JSON.stringify(audit)).not.toContain(remove.number);
      expect(JSON.stringify(audit)).not.toContain(add.name);
    });
  });
  it("restricts caller requests to the calling member and managers, including manual upgrades", async () => {
    const caller = await db.seed(),
      peer = await db.seed(),
      owner = await db.seed();
    const { spaceId } = caller;
    const id = await db.placed(db.service().calls, caller);
    await db.fixture(async () => {
      const { organizationId } = await db.prisma.space.findUniqueOrThrow({
        where: { id: spaceId },
      });
      const createdAt = new Date();
      for (const { userId } of [caller, peer, owner]) {
        await db.prisma.member.create({
          data: { id: userId, userId, organizationId, role: "member", createdAt },
        });
        await db.prisma.spaceMember.create({
          data: {
            id: userId,
            userId,
            spaceId,
            organizationId,
            role: userId === owner.userId ? "owner" : "member",
            createdAt,
          },
        });
      }
      const manager = { spaceId, userId: owner.userId };
      const list = async (userId: string) =>
        (await blockedNumbers(db.prisma, { spaceId, userId }))!.rows;
      await changeBlock(db.prisma, manager, add);
      expect(await list(peer.userId)).toHaveLength(1);
      const stop = () =>
        withLease(db.prisma, phoneCallLeaseKey(id), { ttlMs: PHONE_CALL_LEASE_MS }, async (lease) =>
          callbackStore(db.prisma, id, lease)({ kind: "stop" }),
        );
      await stop();
      const row = (await list(caller.userId))[0]!;
      expect(row.origin).toBe("caller");
      expect(await list(peer.userId)).toEqual([]);
      expect(await list(owner.userId)).toEqual([row]);
      expect(await changeBlock(db.prisma, manager, add)).toBe("duplicate");
      const remove = {
        action: "remove",
        number: row.number,
        origin: row.origin,
        version: row.version,
      } as const;
      expect(await changeBlock(db.prisma, manager, remove)).toBe("changed");
      await stop();
      expect(await changeBlock(db.prisma, manager, remove)).toBe("unchanged");
      expect(await list(caller.userId)).toHaveLength(1);
      const audit = await db.prisma.auditEvent.findMany({
        where: { spaceId, action: "phone.blocked", actorId: caller.userId },
      });
      expect(audit).toHaveLength(2);
      expect(audit[0]?.metadata).toEqual({ origin: "caller" });
      expect(JSON.stringify(audit)).not.toContain(row.number);
      expect(JSON.stringify(audit)).not.toContain(row.name);
      await db.prisma
        .$executeRaw`UPDATE phone_callback_blocks SET "callUserId"=NULL WHERE "spaceId"=${spaceId}`;
      expect(await list(caller.userId)).toEqual([]);
      expect(await list(owner.userId)).toHaveLength(1);
    });
  });
});
