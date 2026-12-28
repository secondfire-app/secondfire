import { useConfirmedChatLevel } from "@secondfire/chat-ui/reserved-images";
import { useEffect, useRef, useState } from "react";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import { subscribeThread } from "../api/api-live";
import { useSpaceChanges } from "../api/roster-signals";
import { chatLevelsOn } from "./secondfire-chat-levels-on";
import { followSideChatParent } from "./secondfire-side-chat-parent";

type Target = { groupId?: string; botId?: string; sideThreadId?: string };

/**
 * The open chat's level for `ReservedChatContent`. Only the server's latest explicit answer
 * counts, so a saved or cached copy leaves the chat guarded until it comes, and again from the
 * moment new contents, a change in the parent of a side chat, or a document or permission change
 * may have moved it. A side chat also stays guarded while no stream follows its parent.
 */
export function useOpenChatLevel(
  chat: Parameters<typeof useConfirmedChatLevel>[1],
  target: Target,
  context: () => Promise<ApiRequestContext>,
) {
  const levels = chatLevelsOn(chat);
  const { reserved, recheck } = useConfirmedChatLevel(levels, chat, async (signal) =>
    rpc(
      "threads/head",
      target.groupId
        ? { groupId: target.groupId }
        : { botId: target.botId ?? "", sideThreadId: target.sideThreadId },
      { signal, requestContext: await context() },
    ),
  );
  useSpaceChanges("koalaWorkspace", recheck, levels);
  const contextRef = useRef(context);
  contextRef.current = context;
  const parentBotId = levels && target.sideThreadId ? target.botId : undefined;
  const [followedParent, setFollowedParent] = useState<string>();
  useEffect(() => {
    if (!parentBotId) return;
    const controller = new AbortController();
    const target = { botId: parentBotId };
    void followSideChatParent(
      {
        head: async (signal) =>
          rpc("threads/head", target, { signal, requestContext: await contextRef.current() }),
        subscribe: async (cursor, onEvent, onOpen, signal) =>
          subscribeThread(target, cursor, onEvent, signal, await contextRef.current(), onOpen),
      },
      recheck,
      (following) => setFollowedParent(following ? parentBotId : undefined),
      controller.signal,
    );
    return () => controller.abort();
  }, [parentBotId, recheck]);
  return {
    reserved: parentBotId && followedParent !== parentBotId ? undefined : reserved,
    chatId: chat?.threadId ?? "",
  };
}
