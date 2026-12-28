import type {
  Bot,
  DashboardCardItem,
  DashboardListOutput,
  MessageBlock,
} from "@secondfire/contracts";
import { plainTextFromMarkdown } from "../messages/markdown-plain.js";

type WaitingBot = Pick<Bot, "id" | "threadStatus">;

/** What waits for this person: the cards they may answer, and the bots stopped at a screen. */
export type NeedsYou<TBot> = {
  cards: DashboardCardItem[];
  /** Bots that asked the person to take over their computer. That request has no card. */
  screens: TBot[];
  count: number;
  /** The server holds more cards than it sent, so the count is a floor. */
  more: boolean;
};

export function needsYou<TBot extends WaitingBot>(
  list: DashboardListOutput,
  bots: readonly TBot[],
): NeedsYou<TBot> {
  // The server also lists the cards that only a colleague can answer.
  const cards = list.items.filter((card) => card.canAnswer);
  const screens = bots.filter((bot) => bot.threadStatus === "waiting_takeover");
  return {
    cards,
    screens,
    count: cards.length + screens.length,
    more: list.pendingCount > list.items.length,
  };
}

/** What a card is about, beside its question: what would leave, or what it would cost. */
export type CardSubject = {
  kind: "email" | "message" | "post" | "payment" | "note";
  title: string;
  /** Who receives it, or what is paid for. */
  detail: string;
  /** All of it, for a page with room to read it. Empty when the title already is. */
  text: string;
};

const oneLine = (text: string) => plainTextFromMarkdown(text).replace(/\s+/g, " ").trim();

/** Null when the question already says everything the card knows. */
export function cardSubject(block: MessageBlock): CardSubject | null {
  switch (block.kind) {
    case "ask": {
      const draft = block.outgoingDraft?.values;
      if (draft?.kind === "email")
        return {
          kind: "email",
          title: draft.subject.trim() || oneLine(draft.body),
          detail: draft.to,
          text: draft.body.trim(),
        };
      if (draft?.kind === "message")
        return {
          kind: "message",
          title: oneLine(draft.body),
          detail: draft.to,
          text: draft.body.trim(),
        };
      if (draft?.kind === "post")
        return { kind: "post", title: oneLine(draft.body), detail: "", text: draft.body.trim() };
      if (block.receipt?.amount)
        return {
          kind: "payment",
          title: block.receipt.amount,
          detail: block.receipt.items.map((item) => item.name).join(", "),
          text: "",
        };
      // A command or a file is read whole on its card, never cut to one line here.
      const note = block.detailFormat === "code" ? "" : oneLine(block.detail ?? "");
      return note ? { kind: "note", title: note, detail: "", text: "" } : null;
    }
    case "choice":
      return block.subtitle
        ? { kind: "note", title: oneLine(block.subtitle), detail: "", text: "" }
        : null;
    case "app_connect":
      return block.description
        ? { kind: "note", title: oneLine(block.description), detail: "", text: "" }
        : null;
    default:
      return null;
  }
}
