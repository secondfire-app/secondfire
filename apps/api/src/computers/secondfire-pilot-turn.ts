import { wakeRun } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { isFreefallEnabled } from "@rakazo/core";
import { pilotBrowserOn, storedMessageBlocks } from "@rakazo/db";
import type { RouterDeps } from "../router.js";

/**
 * The person is done with Pilot's browser, or skips it, from the window where they had it. Their hold on the screen
 * ends first (`release`), as with any other request for help. Resolves the answered run.
 */
export async function answerPilotTurn<Computer extends { id: string }>(
  deps: RouterDeps,
  actor: Actor,
  bot: { id: string; computer: Computer | null },
  reason: "done" | "skipped",
  runId: string | undefined,
  release: (computer: Computer) => Promise<unknown>,
): Promise<string | null> {
  if (!bot.computer || !isFreefallEnabled()) return null;
  const { turn } = await pilotBrowserOn(deps.prisma, {
    botId: bot.id,
    computerId: bot.computer.id,
    userId: actor.userId,
  });
  if (!turn || (runId && runId !== turn.runId)) return null;
  const messages = await deps.prisma.message.findMany({
    where: { runId: turn.runId, role: "bot" },
    orderBy: { seq: "desc" },
    select: { id: true, threadId: true, blocks: true },
  });
  const card = messages.find((message) =>
    storedMessageBlocks(message).some(
      (block) => block.kind === "ask" && block.approvalEffectId === turn.id,
    ),
  );
  if (!card) return null;
  await release(bot.computer);
  const answered = await deps.events.answerRunInput({
    spaceId: actor.spaceId,
    threadId: card.threadId,
    runId: turn.runId,
    messageId: card.id,
    approvalEffectId: turn.id,
    answeredByUserId: actor.userId,
    answer: reason === "done" ? "allow" : "deny",
  });
  if (!answered) return null;
  await wakeRun(deps.jobs, turn.runId);
  return turn.runId;
}
