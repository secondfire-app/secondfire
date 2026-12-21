import { useConfirmedChatLevel } from "@rakazo/chat-ui/reserved-images";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import { useRosterSignals, useSpaceChanges } from "../api/roster-signals";

/**
 * The open chat's level for `ReservedChatContent`. A saved or cached copy keeps the level it was
 * stored with, so only the server's latest answer counts: the chat stays guarded until it comes,
 * and again from the moment new contents or a document or permission change may have moved it.
 * A side chat's answer includes its parent, whose changes this screen only hears as chat
 * activity in the space, so each such signal asks again.
 */
export function useOpenChatLevel(
  chat: Parameters<typeof useConfirmedChatLevel>[0],
  target: { groupId?: string; botId?: string; sideThreadId?: string },
  context: () => Promise<ApiRequestContext>,
) {
  const { reserved, recheck } = useConfirmedChatLevel(chat, async (signal) =>
    rpc(
      "threads/head",
      target.groupId
        ? { groupId: target.groupId }
        : { botId: target.botId ?? "", sideThreadId: target.sideThreadId },
      { signal, requestContext: await context() },
    ),
  );
  const levels = chat?.voiceLocalOnly !== undefined;
  useSpaceChanges("koalaWorkspace", recheck, levels);
  useRosterSignals(recheck, levels && Boolean(target.sideThreadId));
  return { reserved, chatId: levels ? chat.threadId : "" };
}
