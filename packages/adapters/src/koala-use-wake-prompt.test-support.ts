import type { PrismaClient, Run } from "@rakazo/db";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { buildTurnPrompt } from "./runs/assembly/run-assembly-context.js";
import { loadTurnContext, readThreadHistory } from "./runs/assembly/run-assembly-history.js";
import { loadRunRecords } from "./runs/assembly/run-assembly-records.js";
import { toHistory } from "./runtime/pi/pi-runtime-history.js";

export async function koalaUseSeedWakeSource(
  prisma: PrismaClient,
  run: Pick<Run, "id" | "spaceId" | "userId" | "botId" | "threadId" | "sourceMessageId">,
) {
  const quote = await prisma.message.create({
    data: {
      threadId: run.threadId,
      seq: 0,
      role: "bot",
      botId: run.botId,
      blocks: [{ kind: "text", text: "An earlier quoted reply" }],
    },
  });
  const artifact = await prisma.artifact.create({
    data: {
      spaceId: run.spaceId,
      userId: run.userId,
      botId: run.botId,
      runId: run.id,
      name: "request.png",
      mimeType: "image/png",
      size: 3,
      hash: "invented",
      storageKey: "invented",
    },
  });
  await prisma.message.update({
    where: { id: run.sourceMessageId! },
    data: {
      replyToMessageId: quote.id,
      blocks: [
        { kind: "text", text: "Original request with an image and a quoted reply" },
        {
          kind: "image",
          artifactId: artifact.id,
          name: "request.png",
          mimeType: "image/png",
          imageHandling: "confirm",
        },
      ],
    },
  });
}

export async function koalaUseSoloWakeProbe(prisma: PrismaClient, run: Run) {
  const where = { spaceId: run.spaceId, userId: { not: run.userId } };
  const members = await prisma.spaceMember.findMany({ where });
  await prisma.spaceMember.deleteMany({ where });
  try {
    return {
      current: await koalaUseWakePromptProbe(prisma, run),
      original: await koalaUseWakePromptProbe(prisma, { ...run, sourceMessageId: null }),
    };
  } finally {
    await prisma.spaceMember.createMany({ data: members });
  }
}

/** Exercise the original consumers, rather than inferring prompt behavior from one nullable field. */
export async function koalaUseWakePromptProbe(prisma: PrismaClient, run: Run) {
  const now = new Date("2026-11-17T12:00:00Z");
  const hold = {
    deps: {
      prisma,
      memory: new MarkdownMemoryStore(prisma),
      memoryProviders: { resolve: async () => null },
      secretStore: { load: async () => null },
      artifacts: { get: async () => new Uint8Array([1, 2, 3]) },
      now: () => now,
    },
    run,
    runId: run.id,
    secrets: [],
    takeover: {},
    current: {},
    executionStartedAt: now,
  } as unknown as Parameters<typeof loadRunRecords>[1];
  const saved = {} as Parameters<typeof loadRunRecords>[2]["saved"];
  const records = await loadRunRecords(
    { contextStrategy: "retrieval" } as Parameters<typeof loadRunRecords>[0],
    hold,
    { saved },
  );
  const thread = await readThreadHistory(hold, { records });
  const connected = {
    context: {
      spaceId: run.spaceId,
      userId: run.userId,
      botId: run.botId,
      runId: run.id,
      operationId: run.id,
      traceId: run.id,
      signal: AbortSignal.timeout(30_000),
    },
    semanticMemory: null,
    memoryScope: null,
    discoveredPromise: Promise.resolve([]),
    connectedPlugins: [],
  } as unknown as Parameters<typeof loadTurnContext>[1]["connected"];
  const turnContext = await loadTurnContext(hold, { records, connected, thread });
  const prompt = await buildTurnPrompt(hold, {
    saved,
    records,
    connected,
    thread,
    turnContext,
    model: { resolved: {} },
    computer: { modelSeesImages: false },
    capabilities: { callEndRun: run.trigger === "call_end" },
    tools: { approvedEffects: [], tools: [], teammates: [] },
    ctx: {},
  } as unknown as Parameters<typeof buildTurnPrompt>[1]);
  return {
    prompt: prompt.prompt,
    history: toHistory(prompt.runtimeHistory, prompt.prompt, run.sourceMessageId),
    searchBefore: records.historySearchBeforeSeq,
    currentImages: turnContext.currentTurnImages,
    requiresImage: turnContext.currentRunRequiresImageInput,
  };
}
