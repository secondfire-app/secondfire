/**
 * Koala, rispondere dal telefono (22/11/2026): the commands of a message on a screen that is
 * only touched. A long press on the bubble opens this sheet from the bottom in the place of the
 * glass menu: the six reactions in a row, then the commands in groups, each a full-width row
 * with its icon. It is as tall as what it holds, so the pressed message stays in view above it;
 * where the sheet would cover the message, the chat rises by what is needed.
 *
 * A row is shown only where the menu beside a bubble shows its entry: the same checks decide.
 */

import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageReaction, ThreadMessage } from "@rakazo/contracts";
import { canReactToThreadMessage, MESSAGE_REACTIONS } from "@rakazo/contracts";
import { canMarkMessageUnread, copyableMessageText } from "@rakazo/core";
import { Sheet, SheetContent, SheetTitle } from "@rakazo/ui-web";
import type { LucideIcon } from "lucide-react";
import { Check, Copy, MessageSquareDot, Pencil, Reply, TextCursor } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useKoalaCheckCorrect } from "../koala-check-scope";
import { KoalaSheetHandle, useKoalaSheetDrag } from "../koala-sheet";

/** The space left between the pressed message and the sheet's top edge. */
const LIFT_GAP = 12;
/** The chat is back in its place this long after the sheet starts to leave (the sheet's 350ms). */
const LIFT_BACK_MS = 400;
/** How long «Copiato» shows before the sheet closes. */
const COPIED_MS = 600;

/** How far the chat rises so a message that ends at `rowBottom` clears the sheet. */
export function sheetLift(rowBottom: number, viewportHeight: number, sheetHeight: number): number {
  return Math.max(0, Math.ceil(rowBottom + LIFT_GAP - (viewportHeight - sheetHeight)));
}

/** What the sheet offers for a message, by the same checks as the menu beside a bubble. */
export function messageSheetEntries(
  message: ThreadMessage,
  { markedUnread, correctable }: { markedUnread: boolean; correctable: boolean },
) {
  const hasText = copyableMessageText(message).length > 0;
  return {
    reactions: canReactToThreadMessage(message),
    reply: true,
    markUnread: canMarkMessageUnread(message) && !markedUnread,
    copy: hasText,
    selectText: hasText,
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
}) {
  const { t } = useLingui();
  const correct = useKoalaCheckCorrect(message);
  const entries = messageSheetEntries(message, { markedUnread, correctable: correct !== null });
  const drag = useKoalaSheetDrag(onClose);
  const [copied, setCopied] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Where the focus goes when the sheet closes: back where it was, the field after «Rispondi»,
  // nowhere when another sheet takes its place.
  const after = useRef<"back" | "composer" | "stay">("back");
  const lifted = useRef<HTMLElement | null>(null);
  // The sheet itself takes the focus when it opens: no key looks chosen that is not.
  const popup = useRef<HTMLElement | null>(null);

  const drop = () => {
    const chat = lifted.current;
    lifted.current = null;
    if (!chat) return;
    // «down» keeps the glide for the way back; then the chat is left as it was found.
    chat.setAttribute("data-koala-lifted", "down");
    setTimeout(() => {
      if (chat.getAttribute("data-koala-lifted") !== "down") return;
      chat.removeAttribute("data-koala-lifted");
      chat.style.removeProperty("--koala-sheet-lift");
    }, LIFT_BACK_MS);
  };
  const lift = (sheet: HTMLElement) => {
    // Measured once, when the sheet arrives: the chat is then already on its way up.
    if (lifted.current) return;
    const row = anchor?.closest<HTMLElement>("[data-message-id]");
    const chat = row?.closest<HTMLElement>("[data-koala-transcript-scroll]");
    if (!row || !chat) return;
    const rise = sheetLift(
      row.getBoundingClientRect().bottom,
      window.innerHeight,
      sheet.offsetHeight,
    );
    if (rise === 0) return;
    chat.style.setProperty("--koala-sheet-lift", `${rise}px`);
    chat.setAttribute("data-koala-lifted", "up");
    lifted.current = chat;
  };

  useEffect(() => {
    if (open) {
      after.current = "back";
      setCopied(false);
      return;
    }
    // The chat goes back as the sheet starts to leave, not when it is gone.
    drop();
    if (closing.current) clearTimeout(closing.current);
    closing.current = undefined;
  }, [open]);
  useEffect(
    () => () => {
      drop();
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
        ref={(sheet: HTMLElement | null) => {
          popup.current = sheet;
          if (sheet) lift(sheet);
        }}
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
        {entries.copy || entries.selectText ? (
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
            {entries.selectText ? (
              <SheetRow icon={TextCursor} onClick={() => choose(onSelectText, "stay")}>
                <Trans>Select text</Trans>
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
