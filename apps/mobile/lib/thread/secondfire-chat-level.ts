import { chatsReserved, useConfirmedChatLevel } from "@rakazo/chat-ui/reserved-images";
import { useSpaceChanges } from "../api/roster-signals";

/**
 * Whether the open chat must be read as Reserved. A saved or cached copy keeps the level it was
 * stored with, so it counts as unknown until the server confirms it, and again from the moment
 * a document or permission change may have moved it. A side chat's read includes its parent.
 */
export function useOpenChatReserved(
  chat: Parameters<typeof useConfirmedChatLevel>[0],
  read: Parameters<typeof useConfirmedChatLevel>[1],
) {
  const { level, recheck } = useConfirmedChatLevel(chat, read);
  useSpaceChanges("koalaWorkspace", recheck, chat?.voiceLocalOnly !== undefined);
  return chatsReserved(chat, level);
}
