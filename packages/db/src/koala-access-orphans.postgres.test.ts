import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, Prisma } from "./database/client.js";
import { asSystem, runAsSystem, runAsTenant } from "./database/row-security.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { provisionMessagingIdentity } from "./messaging/messaging.js";

const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_MIGRATION_URL);
// Tables, policies and dense rows live in a database of this suite, dropped at the end.
const isolated = enabled ? await createIsolatedKoalaDatabase() : null;
const suite = enabled ? describe : describe.skip;
suite("Koala deleted-agent durable records", () => {
  const runtime = createDb(isolated?.runtimeUrl as string, { encryptContent: false });
  const db = asSystem(runtime.prisma);
  const stamp = randomUUID();
  const people: Record<string, Awaited<ReturnType<typeof provisionMessagingIdentity>>> = {};
  const tables = [
    "messages",
    "events",
    "usage_records",
    "payments",
    "purchases",
    "feedback_reports",
    "bot_email_sends",
  ];
  beforeAll(async () => {
    for (const name of ["T", "A", "E", "X"])
      people[name] = await runAsSystem("invented orphan access fixture", () =>
        provisionMessagingIdentity(runtime.prisma, {
          provider: "email",
          address: `${name}-${stamp}@example.test`,
        }),
      );
    const company = await db.space.findUniqueOrThrow({ where: { id: people.T!.spaceId } });
    for (const name of ["A", "E"])
      await db.member.create({
        data: {
          id: `${stamp}-${name}`,
          organizationId: company.organizationId,
          userId: people[name]!.userId,
          role: "member",
          createdAt: new Date(),
        },
      });
    await db.$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId") VALUES (${company.id},${people.A!.userId})`;
    const common = {
      id: stamp,
      spaceId: company.id,
      botId: `${stamp}-deleted`,
      userId: people.T!.userId,
      threadId: people.T!.threadId,
    };
    await db.botDeletion.create({
      data: {
        id: common.botId,
        spaceId: company.id,
        name: "Deleted invented",
        deletedByUserId: people.T!.userId,
        memoriesPreserved: false,
      },
    });
    await db.message.create({
      data: {
        id: stamp,
        threadId: common.threadId,
        botId: common.botId,
        seq: 1,
        role: "assistant",
        blocks: [],
      },
    });
    await db.event.create({
      data: {
        id: stamp,
        spaceId: company.id,
        threadId: common.threadId,
        botId: common.botId,
        seq: 1,
        type: "invented",
        payload: {},
      },
    });
    await db.usageRecord.create({
      data: {
        id: stamp,
        spaceId: company.id,
        botId: common.botId,
        userId: common.userId,
        provider: "invented",
        model: "invented",
      },
    });
    await db.payment.create({
      data: {
        ...common,
        threadId: `${stamp}-deleted-thread`,
        operationKey: stamp,
        site: "example.test",
        amount: 100,
        currency: "eur",
      },
    });
    await db.purchase.create({
      data: {
        ...common,
        threadId: `${stamp}-deleted-thread`,
        operationKey: stamp,
        threadGeneration: 0,
        provider: "invented",
        remoteId: stamp,
        merchantName: "Invented",
        merchantUrl: "https://example.test",
        amount: 100,
        currency: "eur",
        status: "paid",
      },
    });
    await db.feedbackReport.create({
      data: {
        ...common,
        threadId: `${stamp}-deleted-thread`,
        runId: `${stamp}-deleted-run`,
        kind: "feedback",
        description: "Invented",
      },
    });
    await db.botEmailSend.create({
      data: { id: stamp, userId: common.userId, botId: common.botId },
    });
  });
  afterAll(async () => {
    // Billing audit prevents runtime deletion; user cleanup handles the remaining durable rows.
    await db.$executeRaw`DELETE FROM purchases WHERE id=${stamp}`;
    await db.$executeRaw`DELETE FROM feedback_reports WHERE id=${stamp}`;
    for (const person of Object.values(people))
      await db.user.deleteMany({ where: { id: person.userId } });
    await runtime.prisma.$disconnect();
    await runtime.pool.end();
    await isolated?.drop();
  });
  it.each(["T", "A", "E", "X"])(
    "exposes durable orphan records only to current company managers (%s)",
    async (name) => {
      await runAsTenant({ spaceId: people.T!.spaceId, userId: people[name]!.userId }, async () => {
        for (const table of tables) {
          const rows = await runtime.prisma.$queryRaw(
            Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE id=${stamp}`,
          );
          expect(rows, table).toEqual(["T", "A"].includes(name) ? [{ id: stamp }] : []);
        }
      });
    },
  );
});
