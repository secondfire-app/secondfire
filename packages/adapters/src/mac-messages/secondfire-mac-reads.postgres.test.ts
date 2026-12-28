import { randomUUID } from "node:crypto";
import { MAC_READ_ACTIONS } from "@secondfire/contracts";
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
  setSpaceSettingOverride,
} from "@secondfire/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InMemoryRealtimeFanout } from "../notifications/realtime.js";
import {
  claimNativeCalendar,
  nativeCalendarDeviceDigest,
  pendingNativeCalendar,
} from "../personal-calendar/native-calendar.js";

type Refused = {
  actor?: () => { userId: string; spaceId: string };
  expectedDisabledBuiltinTools?: string[];
};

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

  it("ends when the Space moves between its own approval rules and the account's", async () => {
    for (const own of [true, false]) {
      await sayYes();
      expect(await consent()).toBe("given");
      await runAsTenant(me, () =>
        setSpaceSettingOverride(db.prisma, me, "confirmations", own).then(() => undefined),
      );
      expect(await consent()).toBe("needed");
    }
  });

  it("never saves an Always allow for one of the reads", async () => {
    for (const matchValue of MAC_READ_ACTIONS)
      await expect(
        runAsTenant(me, () =>
          db.prisma.$transaction((tx) =>
            saveApprovalRule(tx, me, { effect: "always_allow", matchKind: "tool", matchValue }),
          ),
        ),
      ).rejects.toThrow("cannot be always allowed");
  });

  /** Saves the bot's turned-off tools the way its settings and the bot itself do. */
  const turnOff = (
    disabledBuiltinTools: Parameters<typeof commitBotUpdate>[0]["data"]["disabledBuiltinTools"],
    more: Partial<Parameters<typeof commitBotUpdate>[0]> = {},
  ) =>
    runAsTenant(me, () =>
      commitBotUpdate({
        prisma: db.prisma,
        notify: async () => undefined,
        ...me,
        data: { disabledBuiltinTools },
        emitBotUpdated: false,
        ...more,
      }),
    );
  const tools = (disabledBuiltinTools: string[]) =>
    system.bot.update({ where: { id: me.botId }, data: { disabledBuiltinTools } });

  it.each([
    ["set", false],
    ["push", false],
    ["list", false],
    ["list", true],
  ])("ends when one of the reads is turned off for the bot (%s, %s)", async (shape, event) => {
    await tools([]);
    await sayYes();
    const off = ["read_mac_mail"];
    await turnOff(shape === "list" ? off : { [shape]: off }, { emitBotUpdated: event });
    await tools([]);
    expect(await consent()).toBe("needed");
  });

  it("holds when another tool is turned off while one of the reads already is", async () => {
    await tools(["read_mac_mail"]);
    await sayYes();
    await turnOff(["read_mac_mail", "web_search"]);
    await tools([]);
    expect(await consent()).toBe("given");
  });

  it.each([
    ["a person who may not change the bot", { actor: () => other }],
    ["a stale list", { expectedDisabledBuiltinTools: ["shell"] }],
  ])("holds when the save is refused for %s", async (_name, { actor, ...more }: Refused) => {
    await tools([]);
    await sayYes();
    for (const emitBotUpdated of [false, true])
      await expect(
        turnOff(["read_mac_mail"], { ...more, actor: actor?.(), emitBotUpdated }),
      ).rejects.toThrow();
    expect(await consent()).toBe("given");
  });

  it.each(MAC_READ_ACTIONS)("keeps %s on the server without the owner's yes", async (action) => {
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
    const target = { id, runId: record.id, threadId, attemptId: randomUUID() };
    const pending = () =>
      runAsTenant(device, () => pendingNativeCalendar(db.prisma, device, botId));
    const claim = () => runAsTenant(device, () => claimNativeCalendar(db.prisma, device, target));
    expect(await pending()).toEqual([]);
    expect(await claim()).toBeNull();
    await sayYes();
    expect(await pending()).toMatchObject([{ id, ownerAsked: true }]);
    expect(await claim()).toMatchObject({ id, ownerAsked: true });
    // The app checks its claim once more right before it reads.
    expect(await claim()).toMatchObject({ id, ownerAsked: true });
    await runAsTenant(me, () =>
      db.prisma.$transaction((tx) =>
        saveApprovalRule(tx, me, { effect: "deny", matchKind: "tool", matchValue: action }),
      ),
    );
    expect(await claim()).toBeNull();
  });
});
