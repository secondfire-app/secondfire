/**
 * Koala, rispondere dal telefono (ritocco B, 22/11/2026): the text of a message as the person
 * reads it in the bubble, for «Seleziona testo». An agent's reply is drawn by the chat's own
 * Markdown (bold, lists, tables, code), not shown as its source with asterisks and bars; a
 * person's message is its literal text, as its bubble shows it.
 *
 * It holds what «Copia» copies and nothing else: the text, a request's question, a message
 * relayed from a chat app. Cards, files and pictures have no text to select.
 */

import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { MessageBlock, ThreadMessage } from "@rakazo/contracts";
import { koalaWithoutIdentityInstruction } from "@rakazo/contracts";
import { channelMessageLine } from "@rakazo/core";
import type { ComponentProps } from "react";

type Chips = Pick<ComponentProps<typeof ChatMarkdown>, "renderMention" | "onOpenPage">;

/** The text of one block as the bubble draws it, or nothing where the block has none. */
export function selectableBlockText(block: MessageBlock): string {
  if (block.kind === "channel_message") return channelMessageLine(block);
  // The system lines about the agent's name and role are never drawn.
  if (block.kind === "text") return koalaWithoutIdentityInstruction(block.text);
  if (block.kind === "progress" || block.kind === "ask") return block.text;
  return "";
}

export function KoalaSelectableMessage({
  messageRole,
  blocks,
  ...chips
}: {
  /** Whose message it is: a person's own words are drawn as written. */
  messageRole: ThreadMessage["role"];
  /** The blocks as the bubble draws them (mentions named). */
  blocks: readonly MessageBlock[];
} & Chips) {
  return blocks.map((block, index) => {
    const text = selectableBlockText(block);
    if (!text.trim()) return null;
    // A person's bubble stays literal text; so does a line relayed from a chat app.
    if (messageRole === "user" || block.kind === "channel_message")
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: A message's blocks keep their order.
        <p key={index} data-koala-selectable-plain="">
          {text}
        </p>
      );
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: A message's blocks keep their order.
      <ChatMarkdown key={index} {...chips}>
        {text}
      </ChatMarkdown>
    );
  });
}
