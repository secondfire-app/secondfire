import {
  KOALA_PROJECT_CREATE_TOOL,
  KOALA_PROJECT_MOVE_CHAT_TOOL,
  KOALA_PROJECT_UPDATE_TOOL,
} from "@rakazo/contracts";
import { koalaProjectInstruction } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import {
  koalaProjectDefinitions,
  koalaProjectRefusal,
  koalaProjectTools,
} from "./koala-projects-tool.js";
import { koalaTeamInstruction } from "./koala-requests.prompt.js";
import { refusalCode } from "./runs/turn/tool-refusal.js";
import { inferScript } from "./runtime/scripted-runtime.js";

/**
 * Koala fork, progetti (21/11/2026): the agent tools act only on the person's own message, and a
 * project chat's agent reads the project in its system context. The real turns on PostgreSQL are
 * in packages/testkit/src/koala-projects.postgres.test.ts.
 */
function context(patch: { trigger?: string; ownerStartedRun?: boolean; johnnyWrote?: boolean }) {
  return {
    run: {
      trigger: patch.trigger ?? "user",
      sourceMessageId: "message-1",
      spaceId: "space-1",
      userId: "user-1",
      threadId: "thread-1",
    },
    source: { ownerStartedRun: patch.ownerStartedRun ?? true },
    deps: {
      prisma: { $queryRaw: vi.fn(async () => [{ ok: patch.johnnyWrote === true }]) },
    },
  };
}
const TOOLS = [KOALA_PROJECT_CREATE_TOOL, KOALA_PROJECT_UPDATE_TOOL, KOALA_PROJECT_MOVE_CHAT_TOOL];

describe("project tools", () => {
  it("are offered with a description that asks for the person's request", () => {
    expect(koalaProjectDefinitions.map((tool) => tool.name)).toEqual(TOOLS);
    for (const tool of koalaProjectDefinitions)
      expect(tool.description).toContain("Only when the person asks");
  });

  it("act in a turn the person started with their own message", async () => {
    for (const name of TOOLS)
      expect(await koalaProjectRefusal(context({}) as never, name)).toBeNull();
    expect(await koalaProjectRefusal(context({ trigger: "routine" }) as never, "shell")).toBeNull();
  });

  it.each([
    ["a routine", { trigger: "routine" }],
    ["a chat app message", { trigger: "messaging" }],
    ["another agent, an email or a webhook", { trigger: "bot_message", ownerStartedRun: false }],
    ["a message Johnny wrote", { johnnyWrote: true }],
  ])("are refused in a turn started by %s, before any approval", async (_label, patch) => {
    for (const name of TOOLS) {
      const ctx = context(patch);
      const refused = await koalaProjectRefusal(ctx as never, name);
      expect(refused).toEqual({ error: expect.stringContaining("Solo la persona") });
      expect(refusalCode(refused)).toBe("koala_project_not_person");
      const finish = vi.fn(async (result: unknown) => result);
      expect(
        await koalaProjectTools[name]!(
          ctx as never,
          { args: { name: "Sito web", project: "Sito web" }, finish } as never,
        ),
      ).toEqual({ error: expect.stringContaining("Solo la persona") });
    }
  });

  it("are named in the system context only when offered", () => {
    expect(koalaTeamInstruction({ sharedChat: false, group: false, project: true })).toContain(
      "create_project",
    );
    expect(koalaTeamInstruction({ sharedChat: false, group: false, project: false })).not.toContain(
      "create_project",
    );
  });

  it("are reached by the test runtime's phrases", () => {
    const call = (prompt: string) => inferScript(prompt)[0]?.toolCalls?.[0];
    expect(call("create a project named Sito web due 2026-11-28 with people Ada, Gino")).toEqual({
      name: "create_project",
      args: { name: "Sito web", due_date: "2026-11-28", people: ["Ada", "Gino"] },
    });
    expect(call("set the project named Sito web to done")).toEqual({
      name: "update_project",
      args: { project: "Sito web", stage: "done" },
    });
    expect(call("move this chat to the project named Sito web")).toEqual({
      name: "move_chat_to_project",
      args: { project: "Sito web" },
    });
  });
});

describe("the project in a chat's system context", () => {
  it("names the project, its status, due date, client and memory folder", () => {
    const text = koalaProjectInstruction({
      title: "Sito web",
      clientName: "Bianchi Srl",
      stage: "in_progress",
      dueDate: "2026-11-28",
      memoryFolder: "progetti/sito-web",
    });
    expect(text).toContain('This chat belongs to the project "Sito web"');
    expect(text).toContain("Project status: in progress.");
    expect(text).toContain("Due date: 2026-11-28.");
    expect(text).toContain('Client: "Bianchi Srl".');
    expect(text).toContain('Project memory folder: "progetti/sito-web/"');
  });
  it("says there is no due date, and nothing outside projects", () => {
    expect(
      koalaProjectInstruction({
        title: "Sito web",
        clientName: null,
        stage: "todo",
        dueDate: null,
        memoryFolder: "progetti/sito-web",
      }),
    ).toContain("No due date.");
    expect(koalaProjectInstruction(null)).toBeUndefined();
  });
});
