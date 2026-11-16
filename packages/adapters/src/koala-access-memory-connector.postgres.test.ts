import { randomUUID } from "node:crypto";
import type { ConnectorEvent } from "@rakazo/adapter-kit";
import { asSystem, createDb, provisionMessagingIdentity, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SpaceMemoryConnector } from "./space-memory-connector.js";
import { MEMORY_CONFIG, memoryContext, memoryServer } from "./space-memory-test-support.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala shared-memory connector folder boundaries", () => {
  const runtime = createDb(process.env.DATABASE_URL!, { encryptContent: false });
  const db = asSystem(runtime.prisma);
  const stamp = randomUUID();
  const people: Record<string, Awaited<ReturnType<typeof provisionMessagingIdentity>>> = {};
  let provider: SpaceMemoryConnector;
  const fake = memoryServer();
  let response: unknown = { content: [{ type: "text", text: "Invented document" }] };
  beforeAll(async () => {
    for (const name of ["T", "R"])
      people[name] = await runAsSystem("invented memory access fixture", () =>
        provisionMessagingIdentity(runtime.prisma, {
          provider: "email",
          address: `${name}-${stamp}@example.test`,
        }),
      );
    const company = await db.space.findUniqueOrThrow({ where: { id: people.T!.spaceId } });
    await db.member.create({
      data: {
        id: stamp,
        organizationId: company.organizationId,
        userId: people.R!.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await db.bot.update({ where: { id: people.T!.botId }, data: { name: "Legale" } });
    const visible = await db.bot.create({
      data: {
        userId: people.T!.userId,
        spaceId: company.id,
        name: "Visible",
        color: "blue",
        instructions: "Invented",
      },
    });
    await db.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level) VALUES (${stamp},${company.id},${visible.id},'user',${people.R!.userId},'full')`;
    provider = new SpaceMemoryConnector({ ...MEMORY_CONFIG, spaceId: company.id }, db, {
      network: {
        ...fake.network,
        fetch: async (input, init) => {
          const request = new Request(input, init);
          const message = request.method === "POST" ? await request.clone().json() : {};
          const result = await fake.network.fetch(request);
          if (message.method !== "tools/call") return result;
          return Response.json({ jsonrpc: "2.0", id: message.id, result: response });
        },
      },
    });
    people.R = { ...people.R!, spaceId: company.id, botId: visible.id };
  });
  afterAll(async () => {
    await provider?.close();
    for (const person of Object.values(people))
      await db.user.deleteMany({ where: { id: person.userId } });
    await runtime.prisma.$disconnect();
    await runtime.pool.end();
  });
  async function execute(args: Record<string, unknown>, name = "search") {
    const context = memoryContext({ ...people.R!, runId: undefined, operationId: randomUUID() });
    const tool = (await provider.discoverTools(context)).find(
      (tool) => tool.route?.toolName === name,
    )!;
    const events: ConnectorEvent[] = [];
    for await (const event of provider.execute(
      { tool: tool.name, route: tool.route, args, executionId: randomUUID() },
      context,
    ))
      events.push(event);
    return events;
  }
  it.each(["search", "write"])(
    "refuses %s of another agent's hidden folder before the remote call",
    async (name) => {
      const before = fake.state.calls;
      expect(await execute({ document: { path: "/LEGALE/confidential.md" } }, name)).toMatchObject([
        { type: "error" },
      ]);
      expect(fake.state.calls).toBe(before);
    },
  );
  it("also refuses a visible agent folder without the memory facet", async () => {
    const limits = {
      mode: "act",
      email: false,
      files: true,
      computer: false,
      instructions: false,
      memory: false,
      activity: true,
    };
    await db.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES (${`${stamp}-limited`},${people.T!.spaceId},${people.T!.botId},'user',${people.R!.userId},'limited',${JSON.stringify(limits)}::jsonb)`;
    try {
      const before = fake.state.calls;
      expect(await execute({ document: "legale/secret.md" })).toMatchObject([{ type: "error" }]);
      expect(fake.state.calls).toBe(before);
    } finally {
      await db.$executeRaw`DELETE FROM koala_access_grants WHERE id=${`${stamp}-limited`}`;
    }
  });
  it("checks every document beyond the receipt limit and both move endpoints", async () => {
    for (const args of [
      {
        documents: [
          ...Array.from({ length: 25 }, (_, i) => ({ path: `shared/${i}.md` })),
          { path: "legale/secret.md" },
        ],
      },
      { from: "shared/visible.md", to: "legale/secret.md" },
      { path: "shared/../legale/secret.md" },
    ]) {
      const before = fake.state.calls;
      expect(await execute(args, "write")).toMatchObject([{ type: "error" }]);
      expect(fake.state.calls).toBe(before);
    }
  });
  it("filters structured search and JSON text, withholding unstructured search content", async () => {
    const documents = [
      { path: "shared/visible.md", content: "Public invented" },
      { path: "legale/secret.md", content: "Confidential invented" },
    ];
    response = {
      structuredContent: { documents },
      content: [{ type: "text", text: JSON.stringify({ documents }) }],
    };
    const result = JSON.stringify(await execute({ query: "invented" }));
    expect(result).toContain("Public invented");
    expect(result).not.toContain("Confidential invented");
    expect(result).not.toContain("legale");
    response = { content: [{ type: "text", text: "Confidential invented without a path" }] };
    expect(JSON.stringify(await execute({}))).not.toContain("Confidential invented");
    response = {
      structuredContent: { answer: "Confidential invented without a path" },
      content: [],
    };
    expect(JSON.stringify(await execute({}))).not.toContain("Confidential invented");
  });
});
