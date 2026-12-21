import type { ReactNode } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { RemoteImagesContext } from "./markdown";
import {
  MarkdownLinkPromptProvider,
  useMarkdownLinkAppOrigin,
  useMarkdownLinkCopy,
  useMarkdownLinkTrust,
} from "./markdown-link-prompt";
import { RemoteImageScopeContext } from "./secondfire-image-consent";

export { RemoteImageScopeContext } from "./secondfire-image-consent";

type LevelChat = {
  threadId: string;
  voiceLocalOnly?: boolean;
  messages: readonly { id: string; blocks?: readonly unknown[] }[];
};

type ReadLevel = (signal: AbortSignal) => Promise<{ voiceLocalOnly?: unknown; threadId?: unknown }>;

/** Changes when a message arrives or a message's attachments or cards change, not as text streams. */
function contents(chat: LevelChat | null | undefined) {
  return chat?.messages.map((message) => `${message.id}:${message.blocks?.length ?? 0}`).join();
}

/**
 * Whether the open chat is Reserved, as the server answers now. Only an explicit true or false
 * for this very chat counts, read after the chat opened: a stored copy, a missing field or an
 * answer from a server without levels all leave the chat guarded. The answer is dropped from the
 * render that shows new contents in the chat or its parent, and on `recheck` (a change the server
 * signalled), until the read that follows answers. A side chat's answer includes its parent.
 * `levels` says whether this installation has data levels; without them a loaded chat is open.
 */
export function useConfirmedChatLevel(
  levels: boolean,
  chat: LevelChat | null | undefined,
  read: ReadLevel,
  parent?: LevelChat | null,
): { reserved: boolean | undefined; recheck: () => void } {
  const readRef = useRef(read);
  readRef.current = read;
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState<{ key: string; reserved: boolean | undefined }>();
  // A chat that carries a level comes from a server with levels, whatever this build says.
  const guarded = levels || chat?.voiceLocalOnly !== undefined;
  const threadId = guarded ? chat?.threadId : undefined;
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
        const answered = level.threadId === threadId && typeof level.voiceLocalOnly === "boolean";
        setSeen({ key, reserved: answered ? level.voiceLocalOnly === true : undefined });
      },
      () => {
        if (!controller.signal.aborted) setSeen({ key, reserved: undefined });
      },
    );
    return () => controller.abort();
  }, [key, threadId]);
  const recheck = useCallback(() => setRound((n) => n + 1), []);
  if (!guarded) return { reserved: chat ? false : undefined, recheck };
  return { reserved: key !== undefined && seen?.key === key ? seen.reserved : undefined, recheck };
}

const noTrustedSites: readonly string[] = [];

/**
 * A web image request or an opened link can carry chat text to its host. So a Reserved chat, or
 * one whose level is not known yet, keeps web images waiting for a tap and asks before every
 * external link, whatever the reader's settings say. A tap there counts for that conversation
 * only: `chatId` names it in full. The providers stay mounted whichever way the level goes, so
 * the transcript keeps its state; only their values change.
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
  const open = reserved === false;
  const outerLoad = useContext(RemoteImagesContext);
  const outerScope = useContext(RemoteImageScopeContext);
  const outerTrust = useMarkdownLinkTrust();
  const copy = useMarkdownLinkCopy();
  const appOrigin = useMarkdownLinkAppOrigin();
  return (
    <RemoteImagesContext.Provider value={open && outerLoad}>
      <RemoteImageScopeContext.Provider value={open ? outerScope : `${outerScope}/${chatId}`}>
        <MarkdownLinkPromptProvider
          copy={copy}
          appOrigin={appOrigin}
          trustedSites={open ? outerTrust.sites : noTrustedSites}
          trustSite={open ? (outerTrust.trust ?? undefined) : undefined}
        >
          {children}
        </MarkdownLinkPromptProvider>
      </RemoteImageScopeContext.Provider>
    </RemoteImagesContext.Provider>
  );
}
