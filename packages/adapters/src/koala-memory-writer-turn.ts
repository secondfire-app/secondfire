import { koalaWriterAsksToRemember } from "@rakazo/core";
import {
  koalaMemoryWriterEnabled,
  queueKoalaMemoryWriter,
  runAsSystem,
  storedMessageBlocks,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RunContext } from "./runs/assembly/run-context.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026). The end of a turn puts its chat
 * in the writer's queue, in a space whose switch is on; with it off this does one small read and
 * nothing else. The writer starts after the chat has been quiet for ten minutes, and at once when
 * a person asked to remember («ricorda che…») or the turn was a routine's. Never fatal.
 */
type TurnContext = Pick<RunContext, "deps" | "run" | "thread">;

/** The text of the person's message that started the turn, when a person did. */
async function personText(ctx: TurnContext) {
  const { run } = ctx;
  if (!run.sourceMessageId) return "";
  const message = await runAsSystem("koala memory writer: the message a turn answers", () =>
    ctx.deps.prisma.message.findUnique({
      where: { id: run.sourceMessageId as string },
      select: { id: true, threadId: true, role: true, blocks: true, authorUserId: true },
    }),
  );
  if (!message || message.role !== "user" || !message.authorUserId) return "";
  return storedMessageBlocks(message)
    .flatMap((block) =>
      block.kind === "text" && typeof block.text === "string" ? [block.text] : [],
    )
    .join("\n");
}

export async function koalaMemoryWriterAfterTurn(ctx: TurnContext) {
  try {
    const { run, thread } = ctx;
    // A helper's own thread is working text, not a conversation people read.
    if (thread.helperBotId) return;
    if (!(await koalaMemoryWriterEnabled(ctx.deps.prisma, run.spaceId))) return;
    const urgent = run.trigger === "routine" || koalaWriterAsksToRemember(await personText(ctx));
    await queueKoalaMemoryWriter(ctx.deps.prisma, {
      spaceId: run.spaceId,
      threadId: thread.id,
      urgent,
    });
  } catch (error) {
    getLogger().warn("memory writer not queued", {
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
}
