/**
 * Koala, rispondere dal telefono (22/11/2026): «Seleziona testo». On a touch screen a long
 * press on a bubble opens the message's commands, so the bubble itself no longer starts the
 * system's selection. This sheet shows the message's text as the bubble draws it (bold, lists,
 * tables: koala-message-selectable), and there the system selects it with its own handles and
 * its own menu (copy, look up, share). The keys the bubble lays over a table or a block of code
 * are not drawn here: nothing but text is under the finger.
 *
 * With a part of the text selected, «Rispondi citando» replies quoting it: what the selection
 * in the bubble offers on a wide screen.
 */

import { Trans } from "@lingui/react/macro";
import { truncateReplyQuote } from "@rakazo/contracts";
import { Button, Sheet, SheetContent, SheetTitle } from "@rakazo/ui-web";
import { TextQuote } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { KoalaSheetClose, useKoalaSheetDrag } from "../koala-sheet";

/** The part of `text` a selection covers, when the whole selection lies inside `within`. */
export function selectedTextWithin(
  selection: Pick<Selection, "isCollapsed" | "anchorNode" | "focusNode" | "toString"> | null,
  within: Pick<Node, "contains"> | null,
): string {
  if (!selection || !within || selection.isCollapsed) return "";
  if (!within.contains(selection.anchorNode) || !within.contains(selection.focusNode)) return "";
  return truncateReplyQuote(selection.toString().trim());
}

/** How long the selected part outlives its selection. */
const SELECTION_GRACE_MS = 500;

function composerField(): HTMLElement | null {
  return document.querySelector<HTMLElement>('textarea[name="chat-message"]:not(:disabled)');
}

export function KoalaMessageTextSheet({
  open,
  children,
  onClose,
  onQuote,
}: {
  open: boolean;
  /** The message's text, drawn as its bubble draws it. */
  children: ReactNode;
  onClose: () => void;
  /** Replies quoting the selected part; absent where the message cannot be quoted. */
  onQuote?: (quote: string) => void;
}) {
  const drag = useKoalaSheetDrag(onClose);
  const body = useRef<HTMLDivElement>(null);
  // The part selected, kept a moment after the selection goes: a phone may take the selection
  // away as the finger comes down on «Rispondi citando», before the tap arrives.
  const [selected, setSelected] = useState("");
  const quoted = useRef(false);

  useEffect(() => {
    if (!open) return;
    quoted.current = false;
    setSelected("");
    let grace: ReturnType<typeof setTimeout> | undefined;
    const onSelection = () => {
      const part = selectedTextWithin(window.getSelection(), body.current);
      if (grace) clearTimeout(grace);
      grace = undefined;
      if (part) setSelected(part);
      else grace = setTimeout(() => setSelected(""), SELECTION_GRACE_MS);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => {
      if (grace) clearTimeout(grace);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, [open]);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        showCloseButton={false}
        data-koala-message-text-sheet=""
        data-sidebar-swipe="ignore"
        finalFocus={() => (quoted.current ? (composerField() ?? true) : true)}
      >
        <div data-koala-sheet-head="" {...drag}>
          <KoalaSheetClose />
          <SheetTitle>
            <Trans>Select text</Trans>
          </SheetTitle>
        </div>
        {/* Marked as a bubble, so the text takes the bubble's own letters and tables. */}
        <div
          ref={body}
          data-koala-message-text=""
          data-koala-bubble="sheet"
          data-koala-sheet-scroll=""
          dir="auto"
        >
          {children}
        </div>
        {onQuote ? (
          <>
            <p data-koala-message-text-hint="">
              <Trans>Select part of the text to quote it in your reply.</Trans>
            </p>
            <Button
              data-koala-message-quote=""
              disabled={!selected}
              onClick={() => {
                if (!selected) return;
                quoted.current = true;
                window.getSelection()?.removeAllRanges();
                onClose();
                onQuote(selected);
              }}
            >
              <TextQuote aria-hidden="true" strokeWidth={2} />
              <Trans>Reply with quote</Trans>
            </Button>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
