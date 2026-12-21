import {
  chatsReserved,
  ReservedChatContent,
  useConfirmedChatLevel,
} from "@rakazo/chat-ui/reserved-images";
import type { ThreadSnapshot } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { useEffect } from "react";
import type { RpcClient } from "../../../lib/query/rpc";
import { watchWorkspace } from "../../koala-watch";

type HeadTarget = Parameters<RpcClient["threads"]["head"]>[0];

/**
 * An open chat's content, read as Reserved until the server confirms its level, and again from
 * the moment a document or permission change may have moved it. A side chat also follows the chat
 * it was opened from: `parent` is null while that chat loads.
 */
export function OpenChatContent({
  rpc,
  spaceId,
  chat,
  target,
  parent,
  children,
}: {
  rpc: RpcClient;
  spaceId: string | null | undefined;
  chat: ThreadSnapshot | null | undefined;
  target?: HeadTarget;
  parent?: ThreadSnapshot | null;
  children: ReactNode;
}) {
  const head = target ?? (chat?.groupId ? { groupId: chat.groupId } : { botId: chat?.botId });
  const { level, recheck } = useConfirmedChatLevel(
    chat,
    (signal) => rpc.threads.head(head, { signal }),
    parent,
  );
  const levels = chat?.voiceLocalOnly !== undefined;
  useEffect(() => {
    if (!levels || !spaceId) return;
    return watchWorkspace(spaceId, recheck);
  }, [levels, spaceId, recheck]);
  const reserved =
    parent === undefined ? chatsReserved(chat, level) : chatsReserved(chat, parent, level);
  return (
    <ReservedChatContent reserved={reserved} chatId={chat?.threadId ?? ""}>
      {children}
    </ReservedChatContent>
  );
}
