/**
 * Koala, rispondere dal telefono (22/11/2026): «Seleziona testo». On a touch screen a long
 * press on a bubble opens the message's commands, so the bubble itself no longer starts the
 * system's selection. This sheet shows the message's text, as «Copia» copies it, in a plain
 * block the system selects with its own handles and its own menu (copy, look up, share).
 *
 * With a part of the text selected, «Rispondi citando» replies quoting it: what the selection
 * in the bubble offers on a wide screen.
 */

import { Trans } from "@lingui/react/macro";
import { truncateReplyQuote } from "@rakazo/contracts";
import { Button, Sheet, SheetContent, SheetTitle } from "@rakazo/ui-web";
import { TextQuote } from "lucide-react";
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

function composerField(): HTMLElement | null {
  return document.querySelector<HTMLElement>('textarea[name="chat-message"]:not(:disabled)');
}

export function KoalaMessageTextSheet({
  open,
  text,
  onClose,
  onQuote,
}: {
  open: boolean;
  /** The message's text, as «Copia» copies it. */
  text: string;
  onClose: () => void;
  /** Replies quoting the selected part; absent where the message cannot be quoted. */
  onQuote?: (quote: string) => void;
}) {
  const drag = useKoalaSheetDrag(onClose);
  const body = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState("");
  // The finger that touches «Rispondi citando» may take the selection away before the tap
  // arrives: the part selected when the finger came down is the one quoted.
  const held = useRef("");
  const quoted = useRef(false);

  useEffect(() => {
    if (!open) return;
    quoted.current = false;
    held.current = "";
    setSelected("");
    const onSelection = () => setSelected(selectedTextWithin(window.getSelection(), body.current));
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, [open]);

  const quote = selected || held.current;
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
        <div
          ref={body}
          data-koala-message-text=""
          data-koala-sheet-scroll=""
          dir="auto"
          onPointerDown={() => {
            held.current = "";
          }}
        >
          {text}
        </div>
        {onQuote ? (
          <>
            <p data-koala-message-text-hint="">
              <Trans>Select part of the text to quote it in your reply.</Trans>
            </p>
            <Button
              data-koala-message-quote=""
              disabled={!quote}
              onPointerDown={() => {
                held.current = selected;
              }}
              onClick={() => {
                const text = selected || held.current;
                if (!text) return;
                quoted.current = true;
                window.getSelection()?.removeAllRanges();
                onClose();
                onQuote(text);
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
