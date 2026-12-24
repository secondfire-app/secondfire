import { teamChatRunClientNonce } from "@rakazo/db";
import { guestRestrictedTools } from "@rakazo/secondfire/guest-tools";
import { afterEach, expect, it, vi } from "vitest";
import { selectBuiltinToolsForRun } from "../tools/run-tool-selection.js";
import { assemblyTiming } from "./assembly-timing.js";
import { loadRunRecords } from "./run-assembly-records.js";

afterEach(() => vi.unstubAllEnvs());

it("offers temporary Linux sandboxes in app chats to members but not guests", () => {
  function offersSandbox(spaceInsider: boolean) {
    return selectBuiltinToolsForRun({
      trigger: "user",
      messagingChannelRun: false,
      groupId: null,
      computerAvailable: true,
      devSandboxesAvailable: true,
      graphicalToolsAllowed: false,
      semanticMemoryEnabled: false,
      disabledBuiltinTools: guestRestrictedTools(undefined, spaceInsider),
    }).some((tool) => tool.name === "sandbox");
  }

  expect(offersSandbox(true)).toBe(true);
  expect(offersSandbox(false)).toBe(false);
});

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
      { saved: { pinnedTurnModels: {} }, timing: assemblyTiming() } as Input[2],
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
        strings.join(" ").includes("secondfire_pilot_insider") ? [{ allowed: false }] : [],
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
      { saved: { pinnedTurnModels: {} }, timing: assemblyTiming() } as Input[2],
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
