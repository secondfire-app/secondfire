import { randomUUID } from "node:crypto";
import { MAC_READ_ACTIONS } from "@rakazo/contracts";
import {
  asSystem,
  commitBotUpdate,
  createDb,
  createThreadEvents,
  createThreadMessage,
  LocalKeyProvider,
  MAC_READ_ANSWER,
  macReadAllowed,
  macReadConsent,
  provisionMessagingIdentity,
  runAsTenant,
  saveApprovalRule,
} from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InMemoryRealtimeFanout } from "../notifications/realtime.js";
import {
  claimNativeCalendar,
  nativeCalendarDeviceDigest,
  pendingNativeCalendar,
} from "../personal-calendar/native-calendar.js";

const url = process.env.VERIFY_DATABASE === "1" && process.env.DATABASE_URL;

describe.skipIf(!url)("the owner's yes to Mac reads", () => {
  type Identity = { userId: string; spaceId: string; botId: string; threadId: string };
  let db: ReturnType<typeof createDb>;
  let system: ReturnType<typeof asSystem<typeof db.prisma>>;
  let me: Identity;
  let other: Identity;
  let signIn: string;
  const deviceDigest = nativeCalendarDeviceDigest("mac-v1:test");

  beforeAll(async () => {
    db = createDb(url as string, {
      keyProvider: new LocalKeyProvider([{ id: "test-key", key: Buffer.alloc(32, 1) }]),
      encryptContent: true,
    });
    system = asSystem(db.prisma);
    const person = async () => {
      const { userId, spaceId, botId, threadId } = await provisionMessagingIdentity(system, {
        provider: "email",
        address: `mac-reads-${randomUUID()}@example.test`,
      });
      return { userId, spaceId, botId, threadId };
    };
    me = await person();
    other = await person();
  });

  beforeEach(() => {
    signIn = randomUUID();
  });

  afterAll(async () => {
    for (const { userId } of [me, other]) await system.user.delete({ where: { id: userId } });
    await db.pool.end();
  });

  async function run(change: Partial<Identity> = {}, session = signIn) {
    const scope = { ...me, ...change };
    const source = await createThreadMessage(system, {
      threadId: scope.threadId,
      role: "user",
      authorUserId: scope.userId,
      blocks: [{ kind: "text", text: "Invented request" }],
      nativeCalendarSessionId: session,
      nativeCalendarDeviceDigest: deviceDigest,
    });
    const task = await system.task.create({
      data: { ...scope, prompt: "Invented request", status: "running" },
    });
    return system.run.create({
      data: {
        ...scope,
        sourceMessageId: source.id,
        taskId: task.id,
        trigger: "user",
        status: "running",
        leaseOwner: "test-worker",
        leaseFence: 1,
        leaseExpiresAt: new Date(Date.now() + 600_000),
      },
    });
  }

  const effect = (runId: string, answer: "chat" | "once", status: string) =>
    system.externalEffect.create({
      data: {
        spaceId: me.spaceId,
        runId,
        kind: "read_mac_messages",
        idempotencyKey: randomUUID(),
        status,
        request: { limit: 5, [MAC_READ_ANSWER]: answer },
      },
    });

  /** The owner said yes in an earlier turn of this chat. */
  const sayYes = async () => effect((await run()).id, "chat", "completed");
  const consent = async (...next: Parameters<typeof run>) =>
    macReadConsent(system, (await run(...next)).id);

  it("holds for later turns of the same person, bot, chat and Mac sign-in only", async () => {
    await sayYes();
    expect(await consent()).toBe("given");
    expect(await consent({ userId: other.userId })).toBe("needed");
    expect(await consent({ botId: other.botId })).toBe("needed");
    expect(await consent({ threadId: other.threadId })).toBe("needed");
    expect(await consent({}, randomUUID())).toBe("needed");
  });

  it.each(["intended", "denied"])("does not count an answer that is still %s", async (status) => {
    await effect((await run()).id, "chat", status);
    expect(await consent()).toBe("needed");
  });

  it("lets a yes for one read cover that read alone", async () => {
    const { id } = await run();
    const once = await effect(id, "once", "executing");
    expect(await macReadAllowed(system, id, "read_mac_messages")).toBe(true);
    expect(await macReadAllowed(system, id, "read_mac_mail")).toBe(false);
    expect(await consent()).toBe("needed");
    await system.externalEffect.update({ where: { id: once.id }, data: { status: "completed" } });
    expect(await macReadAllowed(system, id, "read_mac_messages")).toBe(false);
  });

  it("ends when the chat is cleared", async () => {
    await sayYes();
    await createThreadEvents(system, new InMemoryRealtimeFanout()).clearThread(me);
    expect(await consent()).toBe("needed");
  });

  it.each(["deny", "require_approval"] as const)(
    "ends when the owner saves a %s rule for one of the reads",
    async (ruleEffect) => {
      await sayYes();
      await runAsTenant(me, () =>
        db.prisma.$transaction((tx) =>
          saveApprovalRule(tx, me, {
            effect: ruleEffect,
            matchKind: "tool",
            matchValue: "Search_Mac_Mail",
          }),
        ),
      );
      expect(await consent()).toBe("needed");
    },
  );

  it.each([["set"], ["push"], ["list"]])(
    "ends when one of the reads is turned off for the bot (%s)",
    async (shape) => {
      await sayYes();
      const off = ["read_mac_mail"];
      await runAsTenant(me, () =>
        commitBotUpdate({
          prisma: db.prisma,
          notify: async () => undefined,
          ...me,
          data: { disabledBuiltinTools: shape === "list" ? off : { [shape]: off } },
          emitBotUpdated: false,
        }),
      );
      await system.bot.update({ where: { id: me.botId }, data: { disabledBuiltinTools: [] } });
      expect(await consent()).toBe("needed");
    },
  );

  it.each(MAC_READ_ACTIONS)("keeps %s on the server until the owner says yes", async (action) => {
    const record = await run();
    const { userId, spaceId, botId, threadId } = me;
    const device = { userId, spaceId, sessionId: signIn, deviceDigest };
    await system.nativeCalendarRequest.create({
      data: {
        ...device,
        id: randomUUID(),
        runId: record.id,
        status: "pending",
        operation: {
          action,
          input:
            action === "read_mac_messages"
              ? {}
              : action === "search_mac_mail"
                ? { query: "invoice" }
                : { messageId: "<a@example.test>" },
        },
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const { id } = await system.nativeCalendarRequest.findFirstOrThrow({
      where: { runId: record.id },
    });
    const target = { id, runId: record.id, threadId };
    const pending = () =>
      runAsTenant(device, () => pendingNativeCalendar(db.prisma, device, botId));
    const claim = () => runAsTenant(device, () => claimNativeCalendar(db.prisma, device, target));
    expect(await pending()).toEqual([]);
    expect(await claim()).toBeNull();
    await sayYes();
    expect(await pending()).toMatchObject([{ id, ownerAsked: true }]);
    expect(await claim()).toMatchObject({ id, ownerAsked: true });
  });
});
