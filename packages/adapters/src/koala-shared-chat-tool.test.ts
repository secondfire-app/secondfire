import { KOALA_SHARED_CHAT_TOOL, KoalaSharedChatInputSchema } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { koalaChatAgentRefusal } from "./koala-chat-agents-tool.js";
import {
  koalaSharedChatDefinition,
  koalaSharedChatRefusal,
  koalaSharedChatTools,
} from "./koala-shared-chat-tool.js";
import { refusalCode } from "./runs/turn/tool-refusal.js";
import { fleetTools } from "./tools/builtin-fleet.tool-definition.js";

/**
 * Koala fork, chat condivisa (21/11/2026): only the person's own message makes the agent create
 * a chat shared with people. The real turn on PostgreSQL is in
 * packages/testkit/src/koala-shared-chat.postgres.test.ts.
 */
function context(patch: { trigger?: string; ownerStartedRun?: boolean; johnnyWrote?: boolean }) {
  return {
    run: {
      trigger: patch.trigger ?? "user",
      sourceMessageId: "message-1",
      spaceId: "space-1",
      userId: "user-1",
    },
    source: { ownerStartedRun: patch.ownerStartedRun ?? true },
    deps: {
      prisma: { $queryRaw: vi.fn(async () => [{ ok: patch.johnnyWrote === true }]) },
    },
  };
}

describe("create_shared_chat", () => {
  it("is allowed in a turn the person started with their own message", async () => {
    expect(await koalaSharedChatRefusal(context({}) as never, KOALA_SHARED_CHAT_TOOL)).toBeNull();
    expect(await koalaSharedChatRefusal(context({ trigger: "routine" }) as never, "shell")).toBe(
      null,
    );
  });

  it.each([
    ["a routine", { trigger: "routine" }],
    ["a chat app message", { trigger: "messaging" }],
    ["another agent, an email or a webhook", { trigger: "bot_message", ownerStartedRun: false }],
    ["a message Johnny wrote", { johnnyWrote: true }],
  ])("is refused in a turn started by %s, before any approval", async (_label, patch) => {
    const ctx = context(patch);
    const refused = await koalaSharedChatRefusal(ctx as never, KOALA_SHARED_CHAT_TOOL);
    expect(refused).toEqual({ error: expect.stringContaining("Solo la persona della chat") });
    expect(refusalCode(refused)).toBe("koala_shared_chat_not_person");
    const finish = vi.fn(async (result: unknown) => result);
    expect(
      await koalaSharedChatTools[KOALA_SHARED_CHAT_TOOL]!(
        ctx as never,
        {
          args: { title: "Tutto il team", everyone: true },
          finish,
        } as never,
      ),
    ).toEqual({ error: expect.stringContaining("Solo la persona della chat") });
  });

  it("needs a title and the people, or everyone", () => {
    expect(KoalaSharedChatInputSchema.safeParse({ everyone: true }).success).toBe(false);
    expect(KoalaSharedChatInputSchema.safeParse({ title: "Sito web" }).success).toBe(false);
    expect(
      KoalaSharedChatInputSchema.safeParse({ title: "Sito web", people: ["Jack"] }).success,
    ).toBe(true);
    expect(
      KoalaSharedChatInputSchema.safeParse({
        title: "Sito web",
        everyone: true,
        agents: ["Designer"],
        all_agents: true,
      }).success,
    ).toBe(false);
  });

  it("tells the agent what a shared chat and a team are, and that a new agent shares nothing", () => {
    expect(koalaSharedChatDefinition.description).toMatch(/^Create a chat shared with people/);
    expect(koalaSharedChatDefinition.description).toContain("Say who sees it");
    const about = (name: string) => fleetTools.find((tool) => tool.name === name)!.description;
    expect(about("create_group")).toMatch(/^Create a group chat/);
    expect(about("create_group")).toContain("for a team of agents use create_team");
    expect(about("create_group")).toContain("create_shared_chat");
    expect(about("spawn_bot")).toContain("It shares nothing with people");
  });
});

describe("add_chat_agent", () => {
  function chatContext(patch: {
    trigger?: string;
    ownerStartedRun?: boolean;
    johnnyWrote?: boolean;
    author?: string | null;
    groupId?: string | null;
    chatBot?: string;
  }) {
    return {
      run: {
        trigger: patch.trigger ?? "user",
        sourceMessageId: "message-1",
        spaceId: "space-1",
        userId: "user-1",
        threadId: "thread-1",
      },
      bot: { id: "bot-1" },
      thread: { id: "thread-1", botId: patch.chatBot ?? "bot-1", groupId: patch.groupId ?? null },
      source: { ownerStartedRun: patch.ownerStartedRun ?? true },
      deps: {
        prisma: {
          $queryRaw: vi.fn(async () => [{ ok: patch.johnnyWrote === true }]),
          message: {
            findFirst: vi.fn(async () => (patch.author === null ? null : { id: "message-1" })),
          },
        },
      },
    };
  }
  it("is allowed only for the person's own message in their chat with this agent", async () => {
    expect(await koalaChatAgentRefusal(chatContext({}) as never, "add_chat_agent")).toBeNull();
    for (const [patch, code] of [
      [{ trigger: "routine" }, "koala_chat_agent_not_person"],
      [{ trigger: "bot_message", ownerStartedRun: false }, "koala_chat_agent_not_person"],
      [{ johnnyWrote: true }, "koala_chat_agent_not_person"],
      [{ author: null }, "koala_chat_agent_not_person"],
      [{ groupId: "group-1" }, "koala_chat_agent_not_here"],
      [{ chatBot: "another-bot" }, "koala_chat_agent_not_here"],
    ] as const) {
      const refused = await koalaChatAgentRefusal(chatContext(patch) as never, "remove_chat_agent");
      expect(refusalCode(refused), JSON.stringify(patch)).toBe(code);
    }
  });
});
