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

type HomePage = NonNullable<DashboardListOutput["home"]>;
export type ScreenRequest = HomePage["takeovers"][number];

/** Read every page before publishing the list. Older servers return the general queue without
 * the viewer's computer requests. It cannot provide a reliable count, even when it is empty. */
export async function readHomeRequests(
  read: (before?: HomePage["next"]) => Promise<DashboardListOutput>,
): Promise<DashboardListOutput> {
  const items: DashboardCardItem[] = [];
  const bots = new Map<string, string>();
  let takeovers: ScreenRequest[] | undefined;
  let next: HomePage["next"];
  do {
    const page = await read(next);
    if (!page.home || page.pendingCount !== page.items.length) {
      throw new Error("Incomplete Home requests");
    }
    takeovers ??= page.home.takeovers;
    for (const card of page.items) {
      if (!card.canAnswer) continue;
      items.push(card);
      bots.set(card.botId, card.botName);
    }
    next = page.home.next;
  } while (next);
  return {
    items,
    pendingCount: items.length,
    bots: [...bots].map(([id, name]) => ({ id, name })),
    home: { takeovers },
  };
}

/** What waits for this person: the cards they may answer and the bots stopped at a screen. */
export type NeedsYou = {
  cards: DashboardCardItem[];
  screens: ScreenRequest[];
  count: number;
};

export function needsYou(list: DashboardListOutput): NeedsYou | null {
  if (!list.home || list.home.next || list.pendingCount !== list.items.length) return null;
  const screens = list.home.takeovers;
  return { cards: list.items, screens, count: list.items.length + screens.length };
}

/**
 * The question a new bot opens with, before its first job: what the person wants it for. Without a
 * model to ask it, the product puts a card of its own in the chat, and no job stands behind that one.
 */
export function isOpening({ block, trigger, runId }: DashboardCardItem): boolean {
  if (block.kind === "choice") return runId === null;
  return trigger === "created" && isQuestionAskBlock(block);
}
