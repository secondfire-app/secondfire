/**
 * Koala, rispondere dal telefono (22/11/2026): the commands of a message on a screen that is
 * only touched. A long press on the bubble opens this sheet from the bottom in the place of the
 * glass menu: the six reactions in a row, then the commands in groups, each a full-width row
 * with its icon. It is as tall as what it holds, so the pressed message stays in view above it;
 * where the sheet would cover the message, the chat rises by what is needed (koala-sheet-lift).
 *
 * A row is shown only where the menu beside a bubble shows its entry: the same checks decide.
 */

import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageReaction, ThreadMessage } from "@rakazo/contracts";
import { canReactToThreadMessage, MESSAGE_REACTIONS } from "@rakazo/contracts";
import { canMarkMessageUnread, copyableMessageText } from "@rakazo/core";
import { Sheet, SheetContent, SheetTitle } from "@rakazo/ui-web";
import type { LucideIcon } from "lucide-react";
import {
  Check,
  Copy,
  ImageDown,
  MessageSquareDot,
  Pencil,
  Reply,
  Square,
  TextCursor,
  Volume2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useKoalaCheckCorrect } from "../koala-check-scope";
import { KoalaSheetHandle, useKoalaSheetDrag } from "../koala-sheet";
import { useKoalaSheetLift } from "./koala-sheet-lift";

/** How long «Copiato» shows before the sheet closes. */
const COPIED_MS = 600;

/** What the sheet offers for a message, by the same checks as the menu beside a bubble. */
export function messageSheetEntries(
  message: ThreadMessage,
  {
    markedUnread,
    correctable,
    savableImage = false,
  }: {
    markedUnread: boolean;
    correctable: boolean;
    /** A picture of the message is drawn, so it can be saved. */
    savableImage?: boolean;
  },
) {
  const hasText = copyableMessageText(message).length > 0;
  return {
    reactions: canReactToThreadMessage(message),
    reply: true,
    markUnread: canMarkMessageUnread(message) && !markedUnread,
    copy: hasText,
    selectText: hasText,
    // The long press took the system's «save image» away from the picture: it is offered here.
    saveImage: savableImage && message.blocks.some((block) => block.kind === "image"),
    correct: correctable,
  };
}

function composerField(): HTMLElement | null {
  return document.querySelector<HTMLElement>('textarea[name="chat-message"]:not(:disabled)');
}

function SheetRow({
  icon: Icon,
  onClick,
  children,
  ...marks
}: {
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <button type="button" data-koala-card-row="" data-koala-row="card" onClick={onClick} {...marks}>
      <Icon aria-hidden="true" strokeWidth={1.75} />
      <span data-koala-card-row-label="">{children}</span>
    </button>
  );
}

export function KoalaMessageSheet({
  open,
  message,
  label,
  anchor,
  ownReactions,
  markedUnread,
  onClose,
  onReply,
  onMarkUnread,
  onReact,
  onCopy,
  onSelectText,
  onShare,
  onSaveImage,
  speech,
}: {
  open: boolean;
  message: ThreadMessage;
  /** The sheet's name: whose message this is and when. */
  label: string;
  /** An element of the pressed message, to find its row and the chat that scrolls. */
  anchor: HTMLElement | null;
  /** The reactions this person already gave to the message. */
  ownReactions?: ReadonlySet<MessageReaction>;
  markedUnread: boolean;
  onClose: () => void;
  onReply: () => void;
  onMarkUnread: () => void;
  onReact: (reaction: MessageReaction) => void;
  /** Copies the message; answers whether the text reached the clipboard. */
  onCopy: () => Promise<boolean>;
  onSelectText: () => void;
  onShare?: () => void;
  /** Saves the pressed picture, or the message's first; absent where none is drawn. */
  onSaveImage?: () => void;
  speech?: { speaking: boolean; disabled: boolean; onSpeak: () => void };
}) {
  const { t } = useLingui();
  const correct = useKoalaCheckCorrect(message);
  const entries = messageSheetEntries(message, {
    markedUnread,
    correctable: correct !== null,
    savableImage: onSaveImage !== undefined,
  });
  const drag = useKoalaSheetDrag(onClose);
  const [copied, setCopied] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Where the focus goes when the sheet closes: back where it was, the field after «Rispondi»,
  // nowhere when another sheet takes its place.
  const after = useRef<"back" | "composer" | "stay">("back");
  // The sheet itself takes the focus when it opens: no key looks chosen that is not.
  const popup = useRef<HTMLDivElement | null>(null);
  useKoalaSheetLift(open, anchor, popup);

  useEffect(() => {
    if (open) {
      after.current = "back";
      setCopied(false);
      return;
    }
    if (closing.current) clearTimeout(closing.current);
    closing.current = undefined;
  }, [open]);
  useEffect(
    () => () => {
      if (closing.current) clearTimeout(closing.current);
    },
    [],
  );

  const choose = (action: () => void, focus: "back" | "composer" | "stay" = "back") => {
    after.current = focus;
    onClose();
    action();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        ref={popup}
        initialFocus={popup}
        side="bottom"
        showCloseButton={false}
        data-koala-message-sheet=""
        data-sidebar-swipe="ignore"
        finalFocus={() => {
          if (after.current === "stay") return false;
          return after.current === "composer" ? (composerField() ?? true) : true;
        }}
        {...drag}
      >
        <SheetTitle className="sr-only">{label}</SheetTitle>
        <KoalaSheetHandle />
        {entries.reactions ? (
          // biome-ignore lint/a11y/useSemanticElements: The reactions are a group of toggles, not form fields.
          <div role="group" aria-label={t`Reactions`} data-koala-message-reactions="">
            {MESSAGE_REACTIONS.map((emoji) => {
              const given = ownReactions?.has(emoji) ?? false;
              return (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  aria-pressed={given}
                  data-koala-press=""
                  // Reactions are only ever added: a second tap on one already given would
                  // add a second one, not take the first away. It closes the sheet and no more.
                  onClick={() => choose(given ? () => {} : () => onReact(emoji))}
                >
                  {emoji}
                </button>
              );
            })}
          </div>
        ) : null}
        <div data-koala-card-group="">
          <SheetRow
            icon={Reply}
            data-testid="koala-message-sheet-reply"
            onClick={() => choose(onReply, "composer")}
          >
            <Trans>Reply</Trans>
          </SheetRow>
          {entries.markUnread ? (
            <SheetRow icon={MessageSquareDot} onClick={() => choose(onMarkUnread)}>
              <Trans>Mark as unread</Trans>
            </SheetRow>
          ) : null}
        </div>
        {entries.copy || entries.selectText || entries.saveImage ? (
          <div data-koala-card-group="">
            {entries.copy ? (
              <SheetRow
                icon={copied ? Check : Copy}
                onClick={() => {
                  if (copied) return;
                  void onCopy().then((ok) => {
                    // A copy that failed opens the window to copy by hand: the sheet leaves.
                    if (!ok) return onClose();
                    setCopied(true);
                    closing.current = setTimeout(onClose, COPIED_MS);
                  });
                }}
              >
                {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
              </SheetRow>
            ) : null}
            {entries.selectText && onShare ? (
              <SheetRow icon={TextCursor} onClick={() => choose(onShare)}>
                Porta nella conoscenza
              </SheetRow>
            ) : null}
            {entries.selectText ? (
              <SheetRow icon={TextCursor} onClick={() => choose(onSelectText, "stay")}>
                <Trans>Select text</Trans>
              </SheetRow>
            ) : null}
            {speech ? (
              <SheetRow
                icon={speech.speaking ? Square : Volume2}
                disabled={speech.disabled}
                onClick={() => choose(speech.onSpeak)}
              >
                {speech.speaking ? <Trans>Stop reading aloud</Trans> : <Trans>Read aloud</Trans>}
              </SheetRow>
            ) : null}
            {entries.saveImage && onSaveImage ? (
              <SheetRow
                icon={ImageDown}
                data-testid="koala-message-sheet-save-image"
                onClick={() => choose(onSaveImage, "stay")}
              >
                <Trans>Save image</Trans>
              </SheetRow>
            ) : null}
          </div>
        ) : null}
        {correct ? (
          <div data-koala-card-group="">
            <SheetRow
              icon={Pencil}
              data-testid="koala-check-correct"
              onClick={() => choose(correct, "stay")}
            >
              <Trans>Correct and remember</Trans>
            </SheetRow>
          </div>
        ) : null}
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </SheetContent>
    </Sheet>
  );
}
