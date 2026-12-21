import { chatsReserved, useConfirmedChatLevel } from "@rakazo/chat-ui/reserved-images";
import { useEffect } from "react";
import { watchWorkspace } from "../../koala-watch";

type LevelChat = Parameters<typeof useConfirmedChatLevel>[0];

/**
 * Whether the open chat must be read as Reserved: unknown until the server confirms its level,
 * and again from the moment a document or permission change may have moved it. A side chat also
 * follows the chat it was opened from.
 */
export function useOpenChatReserved(
  spaceId: string | null | undefined,
  chat: LevelChat,
  read: Parameters<typeof useConfirmedChatLevel>[1],
  // null while the parent chat loads; left out for a chat with no parent.
  parent?: LevelChat,
) {
  const { level, recheck } = useConfirmedChatLevel(chat, read, parent);
  const levels = chat?.voiceLocalOnly !== undefined;
  useEffect(() => {
    if (!levels || !spaceId) return;
    return watchWorkspace(spaceId, recheck);
  }, [levels, spaceId, recheck]);
  return parent === undefined ? chatsReserved(chat, level) : chatsReserved(chat, parent, level);
}
