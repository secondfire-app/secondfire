import { chatsReserved, useConfirmedChatLevel } from "@rakazo/chat-ui/reserved-images";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import { useSpaceChanges } from "../api/roster-signals";

/**
 * Whether the open chat must be read as Reserved. A saved or cached copy keeps the level it was
 * stored with, so it counts as unknown until the server confirms it, and again from the moment
 * a document or permission change may have moved it. A side chat's read includes its parent.
 */
export function useOpenChatReserved(
  chat: Parameters<typeof useConfirmedChatLevel>[0],
  target: { groupId?: string; botId?: string; sideThreadId?: string },
  context: () => Promise<ApiRequestContext>,
) {
  const { level, recheck } = useConfirmedChatLevel(chat, async (signal) =>
    rpc(
      "threads/head",
      target.groupId
        ? { groupId: target.groupId }
        : { botId: target.botId ?? "", sideThreadId: target.sideThreadId },
      { signal, requestContext: await context() },
    ),
  );
  useSpaceChanges("koalaWorkspace", recheck, chat?.voiceLocalOnly !== undefined);
  return chatsReserved(chat, level);
}
