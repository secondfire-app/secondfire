// KOALA: ospiti
import { teamChatRunClientNonce } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
// KOALA: ospiti
import { connectRun, loadRunRecords, tracksRoutineItemsIn } from "./run-assembly-records.js";

type ConnectRunInput = Parameters<typeof connectRun>;

// KOALA: ospiti
it.each([
  ["team-guest", false],
  ["team-owner", true],
])(
  "offers Calendar and CRM to team-chat sender %s only if they own the bot",
  async (senderId, enabled) => {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", "");
    const none = async () => null;
    const empty = async () => [];
    const owner = { userId: "owner-1", botId: "bot-1" };
    const prisma = {
      bot: { findUniqueOrThrow: async () => owner },
      user: { findUnique: async () => ({ labs: ["calendar", "collections"] }) },
      thread: { findUniqueOrThrow: async () => ({ externalConversationId: "conversation-1" }) },
      message: {
        findUnique: async () => ({
          id: "message-1",
          blocks: [{ kind: "text", text: "Hello" }],
          clientNonce: teamChatRunClientNonce("slack", "event-1"),
        }),
        findMany: empty,
      },
      externalConversation: {
        findUnique: async () => ({ ...owner, provider: "slack", workspaceId: "workspace-1" }),
      },
      externalMessage: {
        findUnique: async () => ({
          id: "event-1",
          senderId,
          senderIsBot: false,
          batchContext: null,
        }),
      },
      messagingInstallation: {
        findUnique: async () => ({ ...owner, ownerAddress: "team-owner" }),
      },
      messagingIdentity: { findMany: empty },
      task: { findUniqueOrThrow: none },
      space: { findFirst: none },
      connection: { findMany: empty },
      deploymentSettings: { findUnique: none },
      taughtSkill: { findMany: empty },
      agentSkill: { findMany: empty },
      spaceSettingOverride: { findUnique: none },
      vaultCredential: { findMany: empty },
      secret: { findMany: empty },
      spacePolicy: { findUnique: none },
      $queryRaw: async () => [{ allowed: true }],
    };
    type Input = Parameters<typeof loadRunRecords>;
    const records = await loadRunRecords(
      { contextStrategy: "current" } as Input[0],
      {
        deps: { prisma, memoryProviders: { resolve: none } },
        run: {
          ...owner,
          id: "run-1",
          trigger: "messaging",
          sourceMessageId: "message-1",
          spaceId: "space-1",
          threadId: "thread-1",
        },
        secrets: [],
      } as unknown as Input[1],
      { saved: { pinnedTurnModels: {} } } as Input[2],
    );
    expect(records).toMatchObject({
      messagingChannelRun: false,
      nonOwnerChatRun: !enabled,
      calendarEnabled: enabled,
      collectionsEnabled: enabled,
    });
  },
);

it("disables ticket board and marks spaceInsider false for guest Ivo in Studio Acero Sportello (D4)", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  try {
    const none = async () => null;
    const empty = async () => [];
    const owner = { userId: "nora-acero", botId: "accoglienza" };
    const prisma = {
      bot: { findUniqueOrThrow: async () => owner },
      user: { findUnique: async () => ({ labs: ["board", "calendar", "collections"] }) },
      thread: { findUniqueOrThrow: async () => ({ externalConversationId: null }) },
      message: {
        findUnique: async () => ({
          id: "msg-ivo-1",
          blocks: [{ kind: "text", text: "Ivo allo Sportello Studio Acero" }],
          clientNonce: null,
        }),
        findMany: empty,
      },
      task: { findUniqueOrThrow: none },
      space: { findFirst: none },
      connection: { findMany: empty },
      deploymentSettings: { findUnique: none },
      taughtSkill: { findMany: empty },
      agentSkill: { findMany: empty },
      spaceSettingOverride: { findUnique: none },
      vaultCredential: { findMany: empty },
      secret: { findMany: empty },
      spacePolicy: { findUnique: none },
      $queryRaw: async (strings: TemplateStringsArray) =>
        strings.join(" ").includes("koala_pilot_insider") ? [{ allowed: false }] : [],
    };
    type Input = Parameters<typeof loadRunRecords>;
    const records = await loadRunRecords(
      { contextStrategy: "current" } as Input[0],
      {
        deps: { prisma, memoryProviders: { resolve: none } },
        run: {
          id: "run-ivo-1",
          userId: "ivo-acero",
          botId: "accoglienza",
          trigger: "user",
          sourceMessageId: "msg-ivo-1",
          spaceId: "sportello-acero",
          threadId: "thread-sportello",
        },
        secrets: [],
      } as unknown as Input[1],
      { saved: { pinnedTurnModels: {} } } as Input[2],
    );
    expect(records).toMatchObject({
      spaceInsider: false,
      ticketBoardEnabled: false,
      calendarEnabled: false,
      collectionsEnabled: false,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("connecting a run", () => {
  it("does not leave a failed tool discovery unhandled when a setup step throws before it is awaited", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const hold = {
        deps: {
          events: { append: async () => undefined },
          // A vi.fn rejection is observed by the spy itself and could never go unhandled.
          connector: { discoverTools: () => Promise.reject(new Error("discovery failed")) },
        },
        run: { spaceId: "space-1", userId: "user-1", trigger: "user", routineId: null },
        runId: "run-1",
        fence: 1,
        computerLease: null,
        lease: { valid: true },
        abort: { controller: null },
      } as unknown as ConnectRunInput[1];
      const records = {
        bot: { id: "bot-1" },
        thread: { id: "thread-1" },
        configuredMemory: null,
        storedConnections: [],
      } as unknown as ConnectRunInput[2]["records"];

      const connected = await connectRun(
        { executorDeps: {} } as unknown as ConnectRunInput[0],
        hold,
        { records },
      );
      // The steps that read history run here; one of them throwing leaves discovery unawaited.
      await new Promise((resolve) => setImmediate(resolve));

      expect(unhandled).not.toHaveBeenCalled();
      // The step that does await discovery still fails setup with its error.
      await expect(connected.discoveredPromise).rejects.toThrow("discovery failed");
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});

describe("where a routine tracks items", () => {
  const chat = { botId: null, memberBotId: null, groupId: null, externalConversationId: null };

  it("tracks in the bot's shared chat and in a member's private chat with it", () => {
    expect(tracksRoutineItemsIn({ ...chat, botId: "bot-1" }, "bot-1")).toBe(true);
    expect(tracksRoutineItemsIn({ ...chat, memberBotId: "bot-1" }, "bot-1")).toBe(true);
  });

  it("does not track in another bot's chat, a group or an outside conversation", () => {
    expect(tracksRoutineItemsIn({ ...chat, memberBotId: "bot-2" }, "bot-1")).toBe(false);
    expect(tracksRoutineItemsIn({ ...chat, groupId: "group-1" }, "bot-1")).toBe(false);
    expect(
      tracksRoutineItemsIn(
        { ...chat, botId: "bot-1", externalConversationId: "team-chat" },
        "bot-1",
      ),
    ).toBe(false);
  });
});
