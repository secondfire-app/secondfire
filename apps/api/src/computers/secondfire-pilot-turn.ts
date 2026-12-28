import { answerTurn } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import { isFreefallEnabled } from "@secondfire/core";
import { pilotBrowserOn } from "@secondfire/db";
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
  const { spaceId, userId } = actor;
  const card = { spaceId, userId, runId: turn.runId, card: turn.id };
  const answered = await answerTurn(deps, card, answer, () => release(bot.computer!));
  return answered ? turn.runId : null;
}
