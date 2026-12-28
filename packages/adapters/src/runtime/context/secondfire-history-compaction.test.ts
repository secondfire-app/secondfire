import type { AgentRuntime } from "@secondfire/adapter-kit";
import type { MessageBlock } from "@secondfire/contracts";
import { currentDbContext } from "@secondfire/db";
import { describe, expect, it, vi } from "vitest";
import { compactHistory } from "./history-compaction.js";

type HarnessMessage = { seq: number; role: string; blocks: MessageBlock[] };

function compactionHarness({
  messages,
  deploymentModelKey,
}: {
  messages: HarnessMessage[];
  deploymentModelKey: string;
}) {
  const thread = {
    id: "thread-1",
    botId: "bot-1",
    spaceId: "workspace-1",
    userId: "user-1",
    nextMessageSeq: messages.length,
    historyCompactionGeneration: 0,
    historyCompactedUpToSeq: null as number | null,
    historyCompactionSummary: null as string | null,
  };
  const prisma = {
    $queryRaw: vi.fn(
      async (query: TemplateStringsArray): Promise<unknown[]> =>
        query.join(" ").includes("secondfire_pilot_insider") ? [{ allowed: true }] : [],
    ),
    thread: {
      findUniqueOrThrow: async () => ({ ...thread }),
      updateMany: async ({ data }: { data: Partial<typeof thread> }) => {
        Object.assign(thread, data);
        return { count: 1 };
      },
    },
    spaceMember: { findUnique: async () => ({ id: "member-1" }), count: async () => 1 },
    bot: { findMany: async () => [{ id: "bot-1", name: "Anya" }] },
    message: { findMany: async () => messages },
  };
  const saveMemory = vi.fn(async () => ({ ok: true, value: undefined }));
  const memoryProviders = {
    resolve: vi.fn(async () => ({
      defaultScope: "isolated",
      provider: { save: saveMemory },
    })),
  };
  const deps = {
    prisma,
    runtime: {
      describe: () => ({ capabilities: { compaction: true } }),
      run: vi.fn<AgentRuntime["run"]>(async function* () {
        yield { type: "done", text: "Summary of 50 messages." };
      }),
    },
    deploymentModelConfigured: true,
    deploymentModelKey,
    memoryProviders,
  } as unknown as Parameters<typeof compactHistory>[0];
  return { deps, thread, prisma, memoryProviders, saveMemory };
}

describe("compactHistory with Koala permissions", () => {
  it("compacts locally without sending summaries to external memory when the thread has restricted Studio Acero data", async () => {
    const messages: HarnessMessage[] = Array.from({ length: 50 }, (_, i) => ({
      seq: i,
      role: i % 2 === 0 ? "user" : "bot",
      blocks:
        i === 0
          ? [
              { kind: "text", text: "Bilancio riservato Studio Acero per Nora e Ada." },
              {
                kind: "file",
                artifactId: "acero-riservato",
                mimeType: "application/pdf",
                name: "bilancio-acero.pdf",
                size: 512,
              },
            ]
          : [{ kind: "text", text: `message ${i}` }],
    }));
    const harness = compactionHarness({ deploymentModelKey: "openrouter-key", messages });
    const baseQueryRaw = harness.prisma.$queryRaw.getMockImplementation()!;
    harness.prisma.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => {
      if (strings.join(" ").includes("secondfire_document_levels")) {
        return [{ level: "riservato" }];
      }
      return baseQueryRaw(strings);
    });
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      await compactHistory(harness.deps, "thread-1");
      expect(harness.thread.historyCompactedUpToSeq).toBe(49);
      expect(harness.thread.historyCompactionSummary).toBe("Summary of 50 messages.");
      expect(harness.prisma.$queryRaw).toHaveBeenCalledTimes(2);
      expect(harness.memoryProviders.resolve).not.toHaveBeenCalled();
      expect(harness.saveMemory).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ["guest Ivo requests compaction on Accoglienza", "user-1", "ivo-sportello"],
    ["guest Ivo owns the thread in Sportello", "ivo-sportello", undefined],
  ])(
    "compacts locally without sending summaries to external memory when %s (D4)",
    async (_case, ownerId, requesterId) => {
      const messages: HarnessMessage[] = Array.from({ length: 50 }, (_, i) => ({
        seq: i,
        role: i % 2 === 0 ? "user" : "bot",
        blocks: [
          {
            kind: "text",
            text:
              i === 0
                ? "Ivo allo Sportello Studio Acero: invio i documenti della pratica."
                : `messaggio Sportello ${i}`,
          },
        ],
      }));
      const harness = compactionHarness({ deploymentModelKey: "openrouter-key", messages });
      harness.thread.userId = ownerId;
      const baseQueryRaw = harness.prisma.$queryRaw.getMockImplementation()!;
      harness.prisma.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => {
        if (strings.join(" ").includes("secondfire_pilot_insider")) {
          const ctx = currentDbContext();
          const checkedUser = ctx?.kind === "tenant" ? ctx.userId : undefined;
          return [{ allowed: checkedUser !== "ivo-sportello" }];
        }
        return baseQueryRaw(strings);
      });
      vi.stubEnv("KOALA_PILOT", "1");
      try {
        await compactHistory(harness.deps, "thread-1", requesterId);
        expect(harness.thread.historyCompactedUpToSeq).toBe(49);
        expect(harness.thread.historyCompactionSummary).toBe("Summary of 50 messages.");
        expect(harness.memoryProviders.resolve).not.toHaveBeenCalled();
        expect(harness.saveMemory).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
