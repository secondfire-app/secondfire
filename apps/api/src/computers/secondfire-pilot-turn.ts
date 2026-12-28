import { closeLater, pilotClosing, wakeRun } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { isFreefallEnabled } from "@rakazo/core";
import { leavePilotSite, pilotBrowserOn, storedMessageBlocks } from "@rakazo/db";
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
  const answer = reason === "done" ? "allow" : "deny";
  const answered = await answerTurn(deps, actor, turn, answer, () => release(bot.computer!));
  return answered ? turn.runId : null;
}

/** The answer to the card that asked them to sign in, as if it was given in the chat. */
async function answerTurn(
  deps: RouterDeps,
  actor: Actor,
  { id, runId }: { id: string; runId: string },
  answer: "allow" | "deny",
  before?: () => Promise<unknown>,
) {
  const messages = await deps.prisma.message.findMany({
    where: { runId, role: "bot" },
    orderBy: { seq: "desc" },
    select: { id: true, threadId: true, blocks: true },
  });
  const card = messages.find((message) =>
    storedMessageBlocks(message).some(
      (block) => block.kind === "ask" && block.approvalEffectId === id,
    ),
  );
  if (!card) return false;
  await before?.();
  const answered = await deps.events.answerRunInput({
    spaceId: actor.spaceId,
    threadId: card.threadId,
    runId,
    messageId: card.id,
    approvalEffectId: id,
    answeredByUserId: actor.userId,
    answer,
  });
  if (answered) await wakeRun(deps.jobs, runId);
  return Boolean(answered);
}

/**
 * The person takes away how a site knows them. When they are signing in there right now, that ends too: from the commit
 * on no window leads to that browser, somebody is to turn it off, and their card is answered as when they skip it.
 */
export async function leaveSite(deps: RouterDeps, actor: Actor, botId: string, site: string) {
  const whose = { spaceId: actor.spaceId, userId: actor.userId, botId };
  const left = await deps.prisma.$transaction(async (tx) => {
    const left = await leavePilotSite(tx, whose, site);
    for (const { runId, job, computer, boot, browser, start } of left) {
      const own = { computer, boot, browser, start: start ?? undefined, person: true };
      await deps.jobs.enqueueIn(tx, closeLater(pilotClosing({ ...whose, id: runId }, job, own), 0));
    }
    return left;
  });
  for (const { runId, card } of left)
    if (card) await answerTurn(deps, actor, { id: card, runId }, "deny");
}
