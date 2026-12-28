import type {
  DashboardCardItem,
  DashboardListOutput,
  Space,
  SpaceBot,
} from "@secondfire/contracts";
import { isQuestionAskBlock } from "../asks/ask-kind.js";
import { isRunWaitingOnUser } from "../runs/run-state.js";

/**
 * Whom a bot that stopped waits for. Only the person it asked can answer. The list of the chats
 * does not say who that is, so in a chat that others share too the answer is just "someone".
 */
export function waitsFor(
  { threadStatus, conversationMode }: Pick<SpaceBot, "threadStatus" | "conversationMode">,
  space: Pick<Space, "shared"> | undefined,
): "you" | "someone" | null {
  if (!isRunWaitingOnUser(threadStatus)) return null;
  return space?.shared && conversationMode !== "private" ? "someone" : "you";
}

/** Whether a bot surely waits for this person there. What it asks shows once they open the Space. */
export const waitsInSpace = (space: Pick<Space, "shared" | "bots">) =>
  space.bots.some((bot) => waitsFor(bot, space) === "you");

/** What waits for this person: the cards they may answer, and the bots stopped at a screen. */
export type NeedsYou<TBot> = {
  cards: DashboardCardItem[];
  /** Bots that asked the person to take over their computer. That request has no card. */
  screens: readonly TBot[];
  count: number;
  /** The server holds more cards than it sent, so the count is a floor. */
  more: boolean;
};

export function needsYou<TBot>(
  list: DashboardListOutput,
  screens: readonly TBot[],
): NeedsYou<TBot> {
  // The server also lists the cards that only a colleague can answer.
  const cards = list.items.filter((card) => card.canAnswer);
  return {
    cards,
    screens,
    count: cards.length + screens.length,
    more: list.pendingCount > list.items.length,
  };
}

/**
 * The question a new bot opens with, before its first job: what the person wants it for. Without a
 * model to ask it, the product puts a card of its own in the chat, and no job stands behind that one.
 */
export function isOpening({ block, trigger, runId }: DashboardCardItem): boolean {
  if (block.kind === "choice") return runId === null;
  return trigger === "created" && isQuestionAskBlock(block);
}
