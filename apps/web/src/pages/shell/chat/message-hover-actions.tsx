import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageReaction, ThreadMessage } from "@rakazo/contracts";
import { canReactToThreadMessage, MESSAGE_REACTIONS } from "@rakazo/contracts";
import {
  canMarkMessageUnread,
  canPinMessage,
  copyableMessageText,
  formatTimeSeparator,
  skippableMessageImages,
} from "@rakazo/core";
import { imageSkipActionLabel, imageSkipFailedLabel } from "@rakazo/i18n/image-skip";
import {
  CopyTextFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useCopyText,
} from "@rakazo/ui-web";
import {
  Check,
  Copy,
  ImageOff,
  MessageSquareDot,
  MoreHorizontal,
  Pin,
  PinOff,
  Reply,
  Smile,
  Square,
  Volume2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { KoalaShareKnowledge } from "../../../components/koala-share-knowledge";
import { MessageHoverMetadata } from "../../../components/messages/MessageHoverMetadata";
import { isPendingSendMessage } from "../../../lib/composer/pending-send";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { useSave } from "../../../lib/query/query";

import { useKoalaBubblePress } from "../koala-bubble-press";
import { useKoalaBubbleSwipe } from "../koala-bubble-swipe";
import { useKoalaChatsContext } from "../koala-chats-data";
import { KoalaCheckMenuItem } from "../koala-check-scope";
import { useKoalaTouchScreen } from "../koala-touch-screen";
import { KoalaMessageSheet } from "./koala-message-sheet";
import { KoalaMessageTextSheet } from "./koala-message-text-sheet";
import { koalaSaveImage } from "./koala-save-image";

import { useMessagePins } from "./message-pins";

/** The drawn picture of a message that «Salva immagine» saves: the pressed one, or the first. */
function pressedPicture(
  message: ThreadMessage,
  area: HTMLElement | null,
  pressed: Element | null,
): { src: string; name: string; mimeType: string } | null {
  const mark = "data-koala-image-artifact";
  const pressedId = pressed?.closest(`[${mark}]`)?.getAttribute(mark);
  const row = area?.closest("[data-message-id]") ?? area;
  for (const block of message.blocks) {
    if (block.kind !== "image" || (pressedId && block.artifactId !== pressedId)) continue;
    const drawn = row?.querySelector<HTMLImageElement>(
      `[${mark}="${CSS.escape(block.artifactId)}"] img`,
    );
    if (drawn?.src) return { src: drawn.src, name: block.name, mimeType: block.mimeType };
  }
  return null;
}

type MessageHoverActionsProps = {
  message: ThreadMessage;
  side: "start" | "end";
  /** Names whose message this is, when the chat names speakers. */
  speakerName?: string;
  onReply: (message: ThreadMessage) => void;
  onMarkUnread: (message: ThreadMessage) => void;
  markedUnread?: boolean;
  skipImageTarget?: ArtifactTarget;
  onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  /** Replies quoting a part of the message; the phone's «Seleziona testo» offers it. */
  onQuote?: (message: ThreadMessage, quote: string) => void;
  /** The reactions this person already gave: the phone's sheet shows them chosen. */
  ownReactions?: ReadonlySet<MessageReaction>;
  /** The message's text drawn as its bubble draws it, for the phone's «Seleziona testo». */
  selectableText?: () => ReactNode;
  speech?: { speaking: boolean; disabled: boolean; onSpeak: () => void };
};

export function MessageHoverActions(props: MessageHoverActionsProps) {
  const { message, skipImageTarget } = props;
  const images = skippableMessageImages(message, Boolean(skipImageTarget));
  return skipImageTarget && images.length ? (
    <MessageHoverActionsWithSkip {...props} target={skipImageTarget} images={images} />
  ) : (
    <MessageActions {...props} />
  );
}

function MessageHoverActionsWithSkip({
  target,
  images,
  ...props
}: MessageHoverActionsProps & {
  target: ArtifactTarget;
  images: ReturnType<typeof skippableMessageImages>;
}) {
  const save = useSave({
    save: (artifactId: string, rpc) =>
      rpc.threads.skipImage({ ...target, messageId: props.message.id, artifactId }),
    failed: imageSkipFailedLabel(),
  });
  return <MessageActions {...props} skipImage={{ ...save, images }} />;
}

function MessageActions({
  message,
  side,
  speakerName,
  onReply,
  onMarkUnread,
  markedUnread = false,
  skipImage,
  onReact,
  onQuote,
  ownReactions,
  selectableText,
  speech,
}: MessageHoverActionsProps & {
  skipImage?: {
    run: (artifactId: string) => void;
    pending: boolean;
    images: ReturnType<typeof skippableMessageImages>;
  };
}) {
  const { t } = useLingui();
  const messagePins = useMessagePins();
  const pinned = messagePins?.ids.has(message.id) ?? false;
  const [copiedNow, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  // The text the last successful copy put on the clipboard: a message that changes during the
  // confirmation no longer shows as copied.
  const [copiedText, setCopiedText] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  // Koala: on a touch screen a long press on the bubble opens the commands (koala-bubble-press):
  // the sheet from the bottom on a screen that is only touched, the glass menu elsewhere. There,
  // dragging the bubble sideways replies (koala-bubble-swipe); a press that opens ends the drag.
  const touch = useKoalaTouchScreen();
  const progress = message.id.startsWith("progress:");
  const endSwipe = useRef<() => void>(() => {});
  const press = useKoalaBubblePress(() => endSwipe.current());
  const swipe = useKoalaBubbleSwipe(press.area, () => onReply(message), touch && !progress);
  endSwipe.current = swipe.cancel;
  const currentChat = useKoalaChatsContext()?.chat;
  const canShare = Boolean(
    currentChat?.owned &&
      currentChat.kind === "personal" &&
      currentChat.threadId === message.threadId,
  );
  const [shareOpen, setShareOpen] = useState(false);
  const share = () => {
    setMoreOpen(false);
    press.close();
    setShareOpen(true);
  };
  const [textOpen, setTextOpen] = useState(false);
  // The sheets are built the first time one opens, and stay to finish their way out.
  const sheets = useRef(false);
  const pictureRef = useRef<ReturnType<typeof pressedPicture>>(null);

  // Streaming progress bubbles keep hover free for selection / stop clicks.
  if (progress) return null;
  // A send the server has not confirmed has no stored message to act on yet.
  if (isPendingSendMessage(message)) return null;

  const when = formatTimeSeparator(message.createdAt, i18n.locale || "en", {
    today: t`Today`,
    yesterday: t`Yesterday`,
  });
  let groupLabel = t`Message actions`;
  if (speakerName && when) groupLabel = t`Message actions, ${speakerName}, ${when}`;
  else if (speakerName) groupLabel = t`Message actions, ${speakerName}`;
  else if (when) groupLabel = t`Message actions, ${when}`;
  const copied = copiedNow && copiedText === copyableMessageText(message);
  const sheetOpen = press.open && press.sheet;
  if (sheetOpen || textOpen) sheets.current = true;
  // The sheet says «Copiato» itself: the menu under the bubble does not come back for it.
  const shown = moreOpen || reactionsOpen || (copied && !touch) || (press.open && !press.sheet);

  async function copyText(): Promise<boolean> {
    const text = copyableMessageText(message);
    if (!text) return false;
    const ok = await copy(text);
    if (ok) setCopiedText(text);
    return ok;
  }
  function copyMessage() {
    void copyText();
  }
  // A message that is still being written, or a card's own line, has no place to quote from.
  const quotable = onQuote && !message.id.includes(":");
  // «Salva immagine»: the picture under the finger, or the message's first. Only one that is
  // drawn can be saved; it is looked for when the sheet opens.
  // Kept while the sheet leaves, so its row does not go before the sheet does.
  if (sheetOpen) pictureRef.current = pressedPicture(message, press.area, press.target.current);
  const picture = pictureRef.current;

  const iconButtonClass =
    "grid h-11 w-11 place-items-center text-muted-foreground transition-colors hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:h-7 [@media(hover:hover)_and_(pointer:fine)]:w-7";

  const rail = (
    <MessageHoverMetadata pinned={shown || Boolean(speech?.speaking)} side={side}>
      {/* biome-ignore lint/a11y/useSemanticElements: Chat actions are a control group, not form fields. */}
      <div
        ref={press.ref}
        data-testid="message-hover-actions"
        data-koala-side={side}
        data-koala-open={shown ? "" : undefined}
        role="group"
        aria-label={groupLabel}
        className="flex items-center gap-0.5"
      >
        {canReactToThreadMessage(message) ? (
          <Popover open={reactionsOpen} onOpenChange={setReactionsOpen}>
            <PopoverTrigger aria-label={t`React`} className={iconButtonClass}>
              <Smile size={15} strokeWidth={1.7} />
            </PopoverTrigger>
            <PopoverContent
              align={side === "end" ? "start" : "end"}
              className="w-auto flex-row gap-0 rounded-2xl p-1.5"
              aria-label={t`Reactions`}
            >
              {MESSAGE_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  className="grid h-11 w-11 place-items-center rounded-xl text-heading1 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => {
                    setReactionsOpen(false);
                    press.close();
                    void onReact(message, emoji);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </PopoverContent>
          </Popover>
        ) : null}
        {speech?.speaking ? (
          <button
            type="button"
            aria-label={t`Stop reading aloud`}
            onClick={speech.onSpeak}
            className={iconButtonClass}
          >
            <Square size={13} strokeWidth={1.7} />
          </button>
        ) : null}
        <button
          type="button"
          aria-label={t`Reply`}
          onClick={() => {
            press.close();
            onReply(message);
          }}
          className={iconButtonClass}
        >
          <Reply size={15} strokeWidth={1.7} />
        </button>
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger aria-label={t`More`} className={iconButtonClass}>
            {copied ? (
              <Check size={15} strokeWidth={1.7} />
            ) : (
              <MoreHorizontal size={15} strokeWidth={1.7} />
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align={side === "end" ? "start" : "end"} className="w-auto">
            <DropdownMenuItem
              onClick={() => {
                setMoreOpen(false);
                press.close();
                onReply(message);
              }}
            >
              <Reply size={14} strokeWidth={1.7} />
              <Trans>Reply</Trans>
            </DropdownMenuItem>
            {canMarkMessageUnread(message) && !markedUnread ? (
              <DropdownMenuItem
                onClick={() => {
                  setMoreOpen(false);
                  press.close();
                  onMarkUnread(message);
                }}
              >
                <MessageSquareDot size={14} strokeWidth={1.7} />
                <Trans>Mark as unread</Trans>
              </DropdownMenuItem>
            ) : null}
            {messagePins?.setPin && (pinned || canPinMessage(message)) ? (
              <DropdownMenuItem
                onClick={() => messagePins.setPin?.({ messageId: message.id, pinned: !pinned })}
              >
                {pinned ? <PinOff size={14} /> : <Pin size={14} />}
                {pinned ? <Trans>Unpin message</Trans> : <Trans>Pin message</Trans>}
              </DropdownMenuItem>
            ) : null}
            {skipImage
              ? skipImage.images.map((image) => (
                  <DropdownMenuItem
                    key={image.artifactId}
                    disabled={skipImage.pending}
                    onClick={() => skipImage.run(image.artifactId)}
                  >
                    <ImageOff size={14} />
                    {imageSkipActionLabel(image.name)}
                  </DropdownMenuItem>
                ))
              : null}
            <DropdownMenuItem onClick={copyMessage}>
              <Copy size={14} strokeWidth={1.7} />
              <Trans>Copy</Trans>
            </DropdownMenuItem>
            {canShare && copyableMessageText(message) && !progress ? (
              <DropdownMenuItem onClick={share}>Porta nella conoscenza</DropdownMenuItem>
            ) : null}
            <KoalaCheckMenuItem
              message={message}
              onSelect={() => {
                setMoreOpen(false);
                press.close();
              }}
            />
            {speech && !speech.speaking ? (
              <DropdownMenuItem
                disabled={speech.disabled}
                onClick={() => {
                  setMoreOpen(false);
                  speech.onSpeak();
                }}
              >
                <Volume2 size={14} strokeWidth={1.7} />
                <Trans>Read aloud</Trans>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </div>
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy`}
      />
    </MessageHoverMetadata>
  );
  // A wide screen with a mouse keeps the original's markup, with nothing added.
  if (!touch && !sheets.current && !shareOpen) return rail;
  return (
    <>
      {rail}
      {shareOpen && <KoalaShareKnowledge message={message} onClose={() => setShareOpen(false)} />}
      {touch ? (
        <span data-koala-swipe-reply="" aria-hidden="true">
          <Reply size={17} strokeWidth={2} />
        </span>
      ) : null}
      {sheets.current ? (
        <>
          <KoalaMessageSheet
            open={sheetOpen}
            message={message}
            label={groupLabel}
            anchor={press.area}
            ownReactions={ownReactions}
            speech={speech}
            markedUnread={markedUnread}
            onClose={press.close}
            onReply={() => onReply(message)}
            onMarkUnread={() => onMarkUnread(message)}
            onReact={(reaction) => void onReact(message, reaction)}
            onCopy={copyText}
            onSelectText={() => setTextOpen(true)}
            onShare={canShare ? share : undefined}
            onSaveImage={
              picture
                ? () => void koalaSaveImage(picture.src, picture.name, picture.mimeType)
                : undefined
            }
          />
          <KoalaMessageTextSheet
            open={textOpen}
            onClose={() => setTextOpen(false)}
            onQuote={quotable ? (quote) => onQuote(message, quote) : undefined}
          >
            {/* Drawn only while it shows: a long reply is not laid out twice for nothing. */}
            {textOpen ? (selectableText?.() ?? <p>{copyableMessageText(message)}</p>) : null}
          </KoalaMessageTextSheet>
        </>
      ) : null}
    </>
  );
}
