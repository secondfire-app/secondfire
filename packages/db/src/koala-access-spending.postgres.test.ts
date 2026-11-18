import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  checkPayment,
  recentPayments,
  recordPayment,
  saveSpendingLimit,
  spendingStatus,
} from "./billing/spending.js";
import { createDb } from "./database/client.js";
import { asSystem, runAsSystem, runAsTenant } from "./database/row-security.js";
import {
  seedKoalaAgentGrant,
  seedKoalaCompanyAdmin,
  seedKoalaCompanyMember,
} from "./koala-access-fixtures.test-support.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

// Invented data. The limit belongs to the person across their companies: hiding an agent's
// rows from a reader must never make room for more spending.
describePostgres("Koala spending limit under agent access (PostgreSQL runtime role)", () => {
  const db = databaseUrl ? createDb(databaseUrl, { poolMax: 6 }) : undefined;
  const users: string[] = [];
  afterAll(async () => {
    if (!db) return;
    const system = asSystem(db.prisma);
    await system.organization.deleteMany({ where: { id: { in: users } } });
    await system.user.deleteMany({ where: { id: { in: users } } });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  async function payer() {
    const prisma = db!.prisma;
    const system = asSystem(prisma);
    const id = randomUUID();
    const second = randomUUID();
    users.push(id);
    await system.user.create({
      data: { id, name: "Payer", email: `${id}@example.test`, emailVerified: true },
    });
    await system.organization.create({
      data: { id, name: "Payer", slug: id, createdAt: new Date() },
    });
    await system.space.create({ data: { id, organizationId: id, name: "First", isDefault: true } });
    await system.space.create({ data: { id: second, organizationId: id, name: "Second" } });
    for (const spaceId of [id, second])
      await seedKoalaCompanyMember(prisma, {
        spaceId,
        organizationId: id,
        userId: id,
        role: "owner",
      });
    const agent = async (spaceId: string) => {
      const bot = await system.bot.create({
        data: { spaceId, userId: id, name: "Buyer", color: "#000000" },
      });
      const thread = await system.thread.create({ data: { spaceId, userId: id, botId: bot.id } });
      return { userId: id, spaceId, botId: bot.id, threadId: thread.id };
    };
    const pay = (target: Awaited<ReturnType<typeof agent>>, amount: number) =>
      runAsTenant(target, () =>
        recordPayment(prisma, {
          operationKey: randomUUID(),
          ...target,
          site: "shop.example.test",
          amount,
          currency: "usd",
        }),
      );
    const first = await agent(id);
    await runAsTenant(first, () =>
      saveSpendingLimit(prisma, id, { amount: 1_000, currency: "usd", period: "none" }),
    );
    const spent = (tenant: { spaceId: string; userId: string }) =>
      runAsTenant(tenant, async () => (await spendingStatus(prisma, id)).spent);
    return { id, prisma, system, first, second: await agent(second), agent, pay, spent };
  }

  it("counts one person's payments in every company against their one limit", async () => {
    const h = await payer();
    expect(await h.pay(h.first, 700)).toBeNull();
    expect(await h.pay(h.second, 600)).toMatchObject({ refused: "over_limit", spent: 700 });
    expect(await h.pay(h.second, 300)).toBeNull();
    expect(await h.spent(h.first)).toBe(1_000);
    expect(await h.spent(h.second)).toBe(1_000);
    expect(
      await runAsTenant(h.second, () =>
        checkPayment(h.prisma, { userId: h.id, amount: 1, currency: "usd" }),
      ),
    ).toMatchObject({ refused: "over_limit", spent: 1_000 });
  });

  it("keeps counting what an agent spent after it is deleted or hidden from the payer", async () => {
    const h = await payer();
    const deleted = await h.agent(h.id);
    expect(await h.pay(h.first, 400)).toBeNull();
    expect(await h.pay(deleted, 300)).toBeNull();
    await h.system.bot.delete({ where: { id: deleted.botId } });
    expect(await h.spent(h.first)).toBe(700);
    // The payer becomes an ordinary member with no grant: the agent and its rows are hidden.
    await h.system.spaceMember.update({
      where: { spaceId_userId: { spaceId: h.id, userId: h.id } },
      data: { role: "member" },
    });
    expect(
      await runAsTenant(h.first, () => h.prisma.payment.count({ where: { userId: h.id } })),
    ).toBe(0);
    expect(await h.spent(h.first)).toBe(700);
    expect(await h.pay(h.second, 400)).toMatchObject({ refused: "over_limit", spent: 700 });
  });

  it("lists all of a person's payments to them alone, naming only agents they see here", async () => {
    const h = await payer();
    const gone = await h.agent(h.id);
    expect(await h.pay(h.first, 100)).toBeNull();
    expect(await h.pay(gone, 200)).toBeNull();
    expect(await h.pay(h.second, 300)).toBeNull();
    await h.system.bot.delete({ where: { id: gone.botId } });
    const listed = (tenant: { spaceId: string; userId: string }) =>
      runAsTenant(tenant, async () =>
        (await recentPayments(h.prisma, h.id))
          .map((row) => [row.amount, row.botName])
          .sort((a, b) => Number(a[0]) - Number(b[0])),
      );
    expect(await listed(h.first)).toEqual([
      [100, "Buyer"],
      [200, null],
      [300, null],
    ]);
    expect(await listed(h.second)).toEqual([
      [100, null],
      [200, null],
      [300, "Buyer"],
    ]);

    // An administrator and a colleague who both see the agent read none of the payer's rows.
    for (const role of ["admin", "colleague"] as const) {
      const id = randomUUID();
      users.push(id);
      await h.system.user.create({
        data: { id, name: role, email: `${id}@example.test`, emailVerified: true },
      });
      await seedKoalaCompanyMember(h.prisma, {
        spaceId: h.id,
        organizationId: h.id,
        userId: id,
        role: "member",
      });
      if (role === "admin") await seedKoalaCompanyAdmin(h.prisma, { spaceId: h.id, userId: id });
      else await seedKoalaAgentGrant(h.prisma, { spaceId: h.id, botId: h.first.botId });
      const other = { spaceId: h.id, userId: id };
      expect(
        await runAsTenant(other, () => h.prisma.bot.count({ where: { id: h.first.botId } })),
      ).toBe(1);
      expect(await runAsTenant(other, () => recentPayments(h.prisma, h.id))).toEqual([]);
      expect(
        await runAsTenant(other, () => h.prisma.payment.count({ where: { userId: h.id } })),
      ).toBe(0);
      expect(await h.spent(other)).toBe(0);
    }
  });

  it("still shows the limit setting to a person whose only payments are a hidden agent's", async () => {
    const h = await payer();
    await runAsTenant(h.first, () => saveSpendingLimit(h.prisma, h.id, null));
    expect(await runAsTenant(h.first, () => spendingStatus(h.prisma, h.id))).toMatchObject({
      limit: null,
      shown: false,
    });
    expect(await h.pay(h.first, 100)).toBeNull();
    await h.system.spaceMember.update({
      where: { spaceId_userId: { spaceId: h.id, userId: h.id } },
      data: { role: "member" },
    });
    expect(
      await runAsTenant(h.first, () => h.prisma.payment.count({ where: { userId: h.id } })),
    ).toBe(0);
    expect(await runAsTenant(h.first, () => recentPayments(h.prisma, h.id))).toHaveLength(1);
    expect(await runAsTenant(h.first, () => spendingStatus(h.prisma, h.id))).toMatchObject({
      limit: null,
      shown: true,
    });
  });

  it("enforces the limit for a job that pays on the person's behalf", async () => {
    const h = await payer();
    expect(await h.pay(h.first, 700)).toBeNull();
    const more = { operationKey: randomUUID(), ...h.second, site: "shop.example.test" };
    expect(
      await runAsSystem("test: a system job paying for the person", () =>
        recordPayment(h.prisma, { ...more, amount: 400, currency: "usd" }),
      ),
    ).toMatchObject({ refused: "over_limit", spent: 700 });
  });

  it("never counts another person's payments", async () => {
    const h = await payer();
    const other = await payer();
    expect(await other.pay(other.first, 900)).toBeNull();
    expect(await h.spent(h.first)).toBe(0);
    expect(await h.pay(h.first, 900)).toBeNull();
  });
});
