import type { MessageAuthor, MessageReaction } from "@rakazo/contracts";
import { messageReaction, otherAuthor } from "@rakazo/core";

type ReactionMessage = Parameters<typeof messageReaction>[0] & { author?: MessageAuthor };

/**
 * Koala, rispondere dal telefono (22/11/2026): the reactions this person gave, by the message
 * they sit on, so the phone's sheet shows them chosen. A reaction is a one-emoji reply; only
 * the ones the transcript draws as reactions (`shown`) count, and only this person's own: as
 * with a bubble, a reply with no other author is theirs.
 */
export function koalaOwnReactions(
  messages: readonly ReactionMessage[],
  shown: ReadonlyMap<string, ReadonlyMap<MessageReaction, number>>,
  meId: string | undefined,
): Map<string, Set<MessageReaction>> {
  const own = new Map<string, Set<MessageReaction>>();
  for (const message of messages) {
    const emoji = messageReaction(message);
    const parentId = message.replyToMessageId;
    if (!emoji || !parentId || !shown.get(parentId)?.has(emoji)) continue;
    if (otherAuthor(message.author, meId)) continue;
    const given = own.get(parentId) ?? new Set<MessageReaction>();
    given.add(emoji);
    own.set(parentId, given);
  }
  return own;
}
