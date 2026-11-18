import { randomUUID } from "node:crypto";
import {
  asSystem,
  createDb,
  ensureBoard,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTicket, listBoardTickets } from "./tasks/ticket-tools.js";
import { wakeTicketAssignee } from "./tasks/ticket-wake.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala ticket identities and hidden-agent barrier", () => {
  const runtime = createDb(process.env.DATABASE_URL!, { encryptContent: false });
  const db = asSystem(runtime.prisma);
  const stamp = randomUUID();
  const people: Record<
    string,
    { userId: string; spaceId: string; botId: string; threadId: string }
  > = {};
  let ticketId: string;
  const scope = (name: string) => ({ spaceId: people.T!.spaceId, userId: people[name]!.userId });
  beforeAll(async () => {
    for (const name of ["T", "R", "E"]) {
      people[name] = await runAsSystem("invented ticket access fixture", () =>
        provisionMessagingIdentity(runtime.prisma, {
          provider: "email",
          address: `${name}-${stamp}@example.test`,
        }),
      );
      await db.user.update({ where: { id: people[name]!.userId }, data: { labs: ["board"] } });
    }
    const company = await db.space.findUniqueOrThrow({ where: { id: people.T!.spaceId } });
    for (const name of ["R", "E"])
      await db.member.create({
        data: {
          id: `${stamp}-${name}`,
          organizationId: company.organizationId,
          userId: people[name]!.userId,
          role: "member",
          createdAt: new Date(),
        },
      });
    const limits = {
      mode: "act",
      email: false,
      files: true,
      computer: false,
      instructions: false,
      memory: false,
      activity: true,
    };
    await db.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES (${stamp},${company.id},${people.T!.botId},'user',${people.R!.userId},'limited',${JSON.stringify(limits)}::jsonb)`;
    const board = await ensureBoard(db, company.id);
    const ticket = await db.ticket.create({
      data: {
        boardId: board.id,
        spaceId: company.id,
        number: 1,
        title: "Invented hidden ticket",
        assigneeBotId: people.T!.botId,
        createdByUserId: people.R!.userId,
      },
    });
    ticketId = ticket.id;
    await db.ticketComment.create({
      data: {
        ticketId,
        spaceId: company.id,
        body: "Invented hidden comment",
        authorBotId: people.T!.botId,
      },
    });
    await db.board.update({ where: { id: board.id }, data: { nextNumber: 2 } });
  });
  afterAll(async () => {
    for (const person of Object.values(people))
      await db.user.deleteMany({ where: { id: person.userId } });
    await runtime.prisma.$disconnect();
    await runtime.pool.end();
  });
  it("queues ticket work as the assigning person, never the agent owner", async () => {
    const input = { ...scope("R"), ticketId, botId: people.T!.botId };
    await wakeTicketAssignee({ prisma: db, jobs: { enqueue: vi.fn() } as never }, input);
    const run = await db.run.findFirstOrThrow({
      where: { botId: people.T!.botId, trigger: "tickets" },
      orderBy: { createdAt: "desc" },
    });
    expect(run.userId).toBe(people.R!.userId);
  });
  it("hides tickets and comments from the restricted role and from system tool lists", async () => {
    await runAsTenant(scope("E"), async () => {
      expect(await runtime.prisma.ticket.findMany({ where: { id: ticketId } })).toEqual([]);
      expect(await runtime.prisma.ticketComment.findMany({ where: { ticketId } })).toEqual([]);
    });
    const input = scope("E");
    expect(JSON.stringify(await listBoardTickets({ prisma: db }, input))).not.toContain(ticketId);
  });
  it("accepts a visible shared assignee but refuses a hidden assignee for tool creation", async () => {
    const allowed = await createTicket(
      { prisma: db },
      { ...scope("R"), title: "Allowed", ownerBotId: people.T!.botId },
    );
    expect(allowed).toHaveProperty("ticket");
    expect(
      await createTicket(
        { prisma: db },
        { ...scope("E"), title: "Denied", ownerBotId: people.T!.botId },
      ),
    ).toEqual({ error: "Unknown bot." });
  });
});
