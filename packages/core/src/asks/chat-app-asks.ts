import type { MessageBlock } from "@rakazo/contracts";
import { TAKEOVER_COMPUTER_PENDING_STATE } from "../threads/thread-message-updates.js";
import { isQuestionAskBlock } from "./ask-replies.js";

/** What a chat app adds to a pending question it cannot show as a card. */
export const CHAT_APP_ASK_NOTE = "(Answer in the app.)";

/**
 * How a still-pending question reads in a 1:1 chat app, which cannot show cards: the question,
 * its detail, and its options numbered in order, then where to answer it. Any other request, such
 * as an approval, a secret or an instruction change, keeps to its title: only its card can answer
 * it, and its detail can hold a command, a diff or tool input. An answered one adds nothing. With
 * `appUrl`, the bot's chat in the app, the note ends with that link so chat apps make it tappable.
 */
export function chatAppAskText(block: MessageBlock, appUrl?: string): string | undefined {
  if (block.kind !== "ask" || block.status === "answered") return undefined;
  const lines = isQuestionAskBlock(block)
    ? [
        block.detail?.trim(),
        ...(block.actions ?? []).map((action, index) => `${index + 1}. ${action.label}`),
      ]
    : [];
  // Koala fork, memoria fase 5: an approval waiting on a pending id can be answered right here.
  const code = block.koalaPendingCode ?? block.koalaPendingId;
  const reply = code ? koalaPendingReplyLine(code) : undefined;
  const note = appUrl ? `Answer in the app: ${appUrl}` : CHAT_APP_ASK_NOTE;
  return [block.text.trim(), ...lines, reply ?? note].filter(Boolean).join("\n");
}

/** How to answer a waiting approval from a chat app or an email: the card's own short code. */
export function koalaPendingReplyLine(code: string): string {
  return `Per rispondere da qui scrivi «sì ${code}» per approvare o «no ${code}» per negare.`;
}

/** What a chat app adds to a request to take over the bot's computer screen. */
export const CHAT_APP_TAKEOVER_NOTE = "(Take over the screen in the app.)";

/**
 * A pending takeover request in a 1:1 chat app. The screen can only be used in the app, so the
 * line says what is asked and where to do it.
 */
export function chatAppTakeoverText(block: {
  kind: string;
  state?: string;
  text?: string;
}): string | undefined {
  if (block.kind !== "computer" || block.state !== TAKEOVER_COMPUTER_PENDING_STATE)
    return undefined;
  return [block.text?.trim(), CHAT_APP_TAKEOVER_NOTE].filter(Boolean).join("\n");
}
