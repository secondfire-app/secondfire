import type { ComputerProposal, MessageBlock } from "@secondfire/contracts";
import { isFreefallEnabled } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { storedMessageBlocks } from "@secondfire/db";

/** `pilotSignIn`: nothing to allow, but a browser that the person has to themselves until they give it back. */
export type PendingProposal = ComputerProposal & { pilotSignIn?: true };

function extractProposalFromBlocks(
  blocks: readonly MessageBlock[],
  meta: { runId: string; threadId: string; messageId: string },
): PendingProposal | undefined {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (
      block?.kind === "ask" &&
      block.computerProposal === true &&
      block.status !== "answered" &&
      block.approvalEffectId
    ) {
      return {
        approvalEffectId: block.approvalEffectId,
        runId: meta.runId,
        threadId: meta.threadId,
        messageId: meta.messageId,
        text: block.text,
        ...(block.pilotSignIn && { pilotSignIn: true }),
        ...(block.engineExpiresAt ? { engineExpiresAt: block.engineExpiresAt } : {}),
        ...(block.temporaryTarget ? { temporaryTarget: block.temporaryTarget } : {}),
        ...(block.site ? { site: block.site } : {}),
        ...(block.detail ? { detail: block.detail } : {}),
        ...(block.detailFormat ? { detailFormat: block.detailFormat } : {}),
        ...(block.actions?.some((action) => action.id === "always") ? { allowAlways: true } : {}),
      };
    }
  }
  return undefined;
}

/**
 * Finds the newest unanswered Freefall computer proposal for `viewerId` from already-loaded
 * thread snapshot runs and messages, avoiding an extra database round-trip.
 */
export function findPendingComputerProposalFromMessages(
  activeRuns: ReadonlyArray<{ id: string; status: string; userId: string }>,
  messages: ReadonlyArray<{
    id: string;
    threadId: string;
    runId?: string | null;
    role: string;
    blocks: readonly MessageBlock[];
  }>,
  viewerId: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): PendingProposal | undefined {
  if (!isFreefallEnabled(env) || !viewerId) return undefined;
  const waitingRunIds = new Set(
    activeRuns
      .filter((run) => run.status === "waiting_input" && run.userId === viewerId)
      .map((run) => run.id),
  );
  if (waitingRunIds.size === 0) return undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "bot" || !message.runId || !waitingRunIds.has(message.runId)) {
      continue;
    }
    const found = extractProposalFromBlocks(message.blocks, {
      runId: message.runId,
      threadId: message.threadId,
      messageId: message.id,
    });
    if (found) return found;
  }
  return undefined;
}

/**
 * Loads the newest unanswered Freefall computer proposal waiting for `viewerId` on `botId`.
 * Returns undefined immediately when Freefall is disabled.
 */
export async function loadPendingComputerProposal(
  prisma: Pick<PrismaClient, "run" | "message">,
  input: {
    botId: string;
    spaceId?: string;
    viewerId?: string;
  },
  env: NodeJS.ProcessEnv = process.env,
): Promise<PendingProposal | undefined> {
  if (!isFreefallEnabled(env) || !input.viewerId) return undefined;
  const waitingRuns = await prisma.run.findMany({
    where: {
      botId: input.botId,
      ...(input.spaceId ? { spaceId: input.spaceId } : {}),
      userId: input.viewerId,
      status: "waiting_input",
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 5,
    select: { id: true, threadId: true },
  });
  for (const waiting of waitingRuns) {
    const messages = await prisma.message.findMany({
      where: {
        threadId: waiting.threadId,
        runId: waiting.id,
        role: "bot",
      },
      orderBy: { seq: "desc" },
      take: 10,
      select: { id: true, threadId: true, blocks: true },
    });
    for (const message of messages) {
      const found = extractProposalFromBlocks(storedMessageBlocks(message), {
        runId: waiting.id,
        threadId: message.threadId,
        messageId: message.id,
      });
      if (found) return found;
    }
  }
  return undefined;
}
