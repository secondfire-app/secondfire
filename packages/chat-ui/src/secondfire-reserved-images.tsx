import type { ReactNode } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { RemoteImagesContext } from "./markdown";
import {
  MarkdownLinkPromptProvider,
  useMarkdownLinkAppOrigin,
  useMarkdownLinkCopy,
} from "./markdown-link-prompt";
import { chatImageScope, RemoteImageScopeContext } from "./secondfire-image-consent";

export { RemoteImageScopeContext } from "./secondfire-image-consent";

type LevelChat = {
  threadId: string;
  voiceLocalOnly?: boolean;
  messages: readonly { id: string; blocks?: readonly unknown[] }[];
};

type ReadLevel = (
  signal: AbortSignal,
) => Promise<{ voiceLocalOnly?: boolean; threadId?: string } | undefined>;

/** Changes when a message arrives or a message's attachments or cards change, not as text streams. */
function contents(chat: LevelChat | null | undefined) {
  return chat?.messages.map((message) => `${message.id}:${message.blocks?.length ?? 0}`).join();
}

/**
 * Whether the open chat is Reserved, as the server answers now. A level carried by a cached or
 * reused snapshot can predate a change, so only the server's latest answer counts, whichever way
 * it moved the level; a side chat's answer already includes its parent. The level is unknown from
 * the render that shows new contents in the chat or its parent, or after `recheck` (a change the
 * server signalled), until the read that follows answers. Unknown and a failed read both keep the
 * chat guarded. Without levels a loaded chat is open.
 */
export function useConfirmedChatLevel(
  chat: LevelChat | null | undefined,
  read: ReadLevel,
  parent?: LevelChat | null,
): { reserved: boolean | undefined; recheck: () => void } {
  const readRef = useRef(read);
  readRef.current = read;
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<{ key: string; reserved: boolean | undefined }>();
  const threadId = chat?.voiceLocalOnly === undefined ? undefined : chat.threadId;
  const key =
    threadId === undefined
      ? undefined
      : `${threadId}#${round}#${contents(chat)}#${contents(parent)}`;
  useEffect(() => {
    if (key === undefined) return;
    const controller = new AbortController();
    readRef.current(controller.signal).then(
      (level) => {
        if (controller.signal.aborted) return;
        // A level read for another chat says nothing about this one.
        const mine = level !== undefined && (level.threadId ?? threadId) === threadId;
        setSeen({ key, reserved: mine ? level.voiceLocalOnly === true : undefined });
      },
      () => {
        if (!controller.signal.aborted) setSeen({ key, reserved: undefined });
      },
    );
    return () => controller.abort();
  }, [key, threadId]);
  const recheck = useCallback(() => setRound((n) => n + 1), []);
  if (key === undefined) return { reserved: chat ? false : undefined, recheck };
  return { reserved: seen?.key === key ? seen.reserved : undefined, recheck };
}

const noTrustedSites: readonly string[] = [];

/**
 * A web image request or an opened link can carry chat text to its host. So a Reserved chat, or
 * one whose level is not known yet, keeps web images waiting for a tap and asks before every
 * external link, whatever the reader's settings say. An image tap there counts for that chat only.
 * With a `chatId`, an image the chat already showed stays shown while its level is rechecked: its
 * host already has the request, and only new images wait.
 */
export function ReservedChatContent({
  reserved,
  chatId,
  children,
}: {
  reserved: boolean | undefined;
  chatId: string;
  children: ReactNode;
}) {
  const outerScope = useContext(RemoteImageScopeContext);
  const copy = useMarkdownLinkCopy();
  const appOrigin = useMarkdownLinkAppOrigin();
  if (reserved === false)
    return chatId ? (
      <RemoteImageScopeContext.Provider value={chatImageScope(outerScope, chatId, true)}>
        {children}
      </RemoteImageScopeContext.Provider>
    ) : (
      children
    );
  return (
    <RemoteImagesContext.Provider value={false}>
      <RemoteImageScopeContext.Provider value={chatImageScope(outerScope, chatId, false)}>
        <MarkdownLinkPromptProvider copy={copy} appOrigin={appOrigin} trustedSites={noTrustedSites}>
          {children}
        </MarkdownLinkPromptProvider>
      </RemoteImageScopeContext.Provider>
    </RemoteImagesContext.Provider>
  );
}
