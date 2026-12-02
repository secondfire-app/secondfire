import { randomUUID } from "node:crypto";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  provisionMessagingIdentity,
  runAsSystem,
} from "@rakazo/db";
import { seedKoalaCompanyModel } from "@rakazo/db/koala-access-fixtures-test-support";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

const NOTE = "Johnny ha ricevuto il messaggio: risponde qui.";

/**
 * Koala fork, unione 20/11/2026: the owner's copy on the Mac has no Johnny account and no bridge.
 * Without KOALA_JOHNNY_ENABLED, «@Johnny» is a normal message: it wakes the agent as any message
 * does, opens no case and adds no note; Johnny's own procedures refuse. Invented people and
 * agents, restricted runtime login.
 */
describe.skipIf(!enabled)("Johnny off unless the installation turns him on (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let owner: Actor;
  let botId: string;
  let threadId: string;
  const enqueue = vi.fn().mockResolvedValue(undefined);

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, {
        provider: "test",
        address: `johnny-switch-${randomUUID()}`,
      }),
    );
    botId = identity.botId;
    threadId = identity.threadId;
    owner = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
    // The agent's owner chooses a company connection. Johnny's turn still needs its own grant.
    await seedKoalaCompanyModel(prisma, {
      spaceId: owner.spaceId,
      botId,
      people: [owner.userId],
      provider: "openrouter",
      modelId: "openai/gpt-4o",
    });
    await system.bot.update({
      where: { id: botId },
      data: { modelProvider: "openrouter", modelId: "openai/gpt-4o" },
    });
  });
  afterEach(async () => {
    if (!owner) return;
    await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
    await system.organization.deleteMany({ where: { id: owner.spaceId } });
    await system.user.deleteMany({ where: { id: owner.userId } });
  });
  afterAll(async () => {
    await close?.();
  });

  const depsWith = (koalaJohnnyEnabled?: boolean) =>
    ({
      prisma,
      events: createThreadEvents(prisma),
      jobs: { enqueue, cancel: vi.fn(), close: async () => undefined },
      secrets: { load: vi.fn(async () => "chiave-di-prova-inventata") },
      sandbox: {},
      env: {
        agentRuntime: "pi",
        deploymentModelConfigured: false,
        webOrigin: "http://x",
        ...(koalaJohnnyEnabled === undefined ? {} : { koalaJohnnyEnabled }),
      },
    }) as unknown as RouterDeps;
  const call = async (
    deps: RouterDeps,
    actor: Actor,
    path: string,
    input: Record<string, unknown>,
  ) => {
    const handler = new RPCHandler(createRouter(deps));
    const { response } = await handler.handle(
      new Request(`http://127.0.0.1/rpc/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    return response!;
  };
  const cases = () =>
    system.$queryRaw<Array<{ kind: string; summary: string }>>`
      SELECT kind, summary FROM koala_support_requests WHERE "spaceId" = ${owner.spaceId}`;
  const notes = async () =>
    (
      await system.message.findMany({
        where: { threadId, role: "system" },
        select: { blocks: true },
      })
    ).filter((message) => JSON.stringify(message.blocks).includes(NOTE));
  const runs = () => system.run.findMany({ where: { botId } });
  const sendJohnny = (deps: RouterDeps) =>
    call(deps, owner, "threads/send", {
      botId,
      threadId,
      text: "@Johnny il computer non parte",
      clientNonce: randomUUID(),
    });

  it.each([
    ["no setting", undefined],
    ["an explicit off", false],
  ] as const)("keeps «@Johnny» a normal message with %s", async (_label, setting) => {
    const deps = depsWith(setting);
    const sent = await sendJohnny(deps);
    expect(sent.status).toBe(200);
    // The agent wakes as for any message; nobody is called and nothing says Johnny has it.
    expect(await runs()).toHaveLength(1);
    expect(await cases()).toEqual([]);
    expect(await notes()).toEqual([]);
    const messages = await system.message.count({ where: { threadId } });
    for (const [path, input] of [
      ["koalaJohnny/enable", { botId }],
      ["koalaJohnny/answer", { id: randomUUID(), text: "Risposta inventata." }],
      ["koalaJohnny/write", { chatId: botId, text: "Messaggio inventato." }],
    ] as const) {
      const refused = await call(deps, owner, path, input);
      expect(refused.status, path).toBe(404);
    }
    expect(await cases()).toEqual([]);
    expect(await system.message.count({ where: { threadId } })).toBe(messages);
    expect(await runs()).toHaveLength(1);
  });

  // Ritocco del 22/11/2026: the fixed note is no longer written; the chat hears that the case has
  // a state to show, and the state line says «Johnny ha ricevuto il messaggio».
  it("opens the case and tells the chat its state, without a note, once the switch is on", async () => {
    const sent = await sendJohnny(depsWith(true));
    expect(sent.status).toBe(200);
    expect(await runs()).toHaveLength(1);
    expect(await cases()).toEqual([{ kind: "mention", summary: "@Johnny il computer non parte" }]);
    expect(await notes()).toEqual([]);
    expect(await system.message.count({ where: { threadId, role: "system" } })).toBe(0);
    const told = (await system.event.findMany({ where: { threadId, type: "thread.meta" } })).filter(
      (event) => typeof (event.payload as Record<string, unknown>).koalaJohnnyStatus === "string",
    );
    expect(told).toHaveLength(1);
  });
});
