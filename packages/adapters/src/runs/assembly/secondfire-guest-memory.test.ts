import type { SemanticMemoryProvider } from "@secondfire/adapter-kit";
import { guestRestrictedTools } from "@secondfire/secondfire/guest-tools";
import { describe, expect, it, vi } from "vitest";
import { selectBuiltinToolsForRun } from "../tools/run-tool-selection.js";
import { assemblyTiming } from "./assembly-timing.js";
import { loadTurnContext } from "./run-assembly-history.js";
import { turnSemanticMemory } from "./secondfire-guest-memory.js";
import type { OrganizationMemoryTurn } from "./secondfire-memory-turn.js";

type TurnInput = Parameters<typeof loadTurnContext>;

// Organization memory connected and a local model: the turn itself would allow memory.
const memoryTurn = {
  fallbacks: {},
  modelLocation: "local",
  hideNotes: false,
  hideSemanticMemory: false,
} as unknown as OrganizationMemoryTurn;

function organizationMemory() {
  const recall = vi.fn(async () => ({
    ok: true as const,
    value: [{ id: "m1", memory: "Bilancio 2026: margine 12%", external: false }],
  }));
  const provider = {
    describe: () => ({
      capabilities: { privateMemberScope: true, recallEachRun: true },
    }),
    recall,
  } as unknown as SemanticMemoryProvider;
  return { provider, recall };
}

describe("a guest in a Space with organization memory connected", () => {
  it("gets no memory connection, while members keep it", () => {
    const { provider } = organizationMemory();
    expect(turnSemanticMemory(provider, { memoryTurn, spaceInsider: false })).toBeNull();
    expect(
      turnSemanticMemory(provider, {
        memoryTurn,
        privateMemberUserId: "guest",
        spaceInsider: false,
      }),
    ).toBeNull();
    expect(turnSemanticMemory(provider, { spaceInsider: false })).toBeNull();
    expect(turnSemanticMemory(provider, { memoryTurn, spaceInsider: true })).toBe(provider);
    expect(
      turnSemanticMemory(provider, {
        memoryTurn,
        privateMemberUserId: "member",
        spaceInsider: true,
      }),
    ).toBe(provider);
    expect(turnSemanticMemory(provider, { privateMemberUserId: "member" })).toBeNull();
    expect(
      turnSemanticMemory(provider, {
        memoryTurn: { ...memoryTurn, hideSemanticMemory: true },
        spaceInsider: true,
      }),
    ).toBeNull();
  });

  it("is not offered memory recall even if the turn enables memory", () => {
    const names = (spaceInsider: boolean) =>
      selectBuiltinToolsForRun({
        trigger: "user",
        messagingChannelRun: false,
        groupId: null,
        computerAvailable: false,
        devSandboxesAvailable: false,
        graphicalToolsAllowed: false,
        semanticMemoryEnabled: true,
        semanticMemoryReflects: true,
        nativeMemoryEnabled: true,
        disabledBuiltinTools: guestRestrictedTools(undefined, spaceInsider),
      }).map((tool) => tool.name);
    expect(names(true)).toContain("recall_memory");
    expect(names(false)).not.toContain("recall_memory");
    expect(names(false)).not.toContain("reflect_memory");
  });

  it("puts no notes or recalled memories in the prompt", async () => {
    const { provider, recall } = organizationMemory();
    const loadNotes = vi.fn();
    const spaceInsider = false;
    const context = await loadTurnContext(
      {
        deps: {
          prisma: {
            steeringMessage: { findMany: async () => [] },
            message: { findMany: async () => [] },
          },
          memory: { read: loadNotes, list: loadNotes, readDocuments: loadNotes },
        },
        run: {
          trigger: "user",
          spaceId: "space",
          userId: "guest",
          botId: "bot",
          sourceMessageId: null,
        },
        runId: "run",
      } as unknown as TurnInput[0],
      {
        timing: assemblyTiming(),
        records: {
          bot: { id: "bot" },
          messagingChannelRun: false,
          nonOwnerChatRun: false,
          ownerComputerRoutine: false,
          peerMessage: undefined,
          routineInstructions: undefined,
          task: { prompt: "Che margine ha il bilancio?" },
          thread: { id: "thread", historyCompactedUpToSeq: null },
          ticketBoardEnabled: false,
          conversationThread: { groupId: null },
          privateMemberUserId: null,
          spaceInsider,
        } as unknown as TurnInput[1]["records"],
        connected: {
          context: { spaceId: "space", userId: "guest", botId: "bot" },
          discoveredPromise: Promise.resolve(undefined),
          memoryScope: "space",
          memoryTurn,
          semanticMemory: turnSemanticMemory(provider, { memoryTurn, spaceInsider }),
        } as unknown as TurnInput[1]["connected"],
        thread: {
          compactedHistory: { history: [], usedLocalSummary: false },
          messages: [],
          threadContext: { includeSemanticRecall: true },
        } as unknown as TurnInput[1]["thread"],
      },
    );
    expect(recall).not.toHaveBeenCalled();
    expect(loadNotes).not.toHaveBeenCalled();
    expect(context.memoryDocuments).toEqual([]);
    expect(context.recalledMemories).toEqual([]);
    expect(context.nativeMemoryEnabled).toBe(false);
    expect(context.semanticMemoryEnabled).toBe(false);
  });
});
