/**
 * Koala: pieces shared by the windows that the second look draws as sheets from the bottom on a
 * phone (the new agent, sheet 49): the round X at the top left, the handle and the drag that
 * closes a sheet, and the koala's size.
 */

import { useLingui } from "@lingui/react/macro";
import { Button, DialogClose } from "@rakazo/ui-web";
import { XIcon } from "lucide-react";
import type { TouchEvent } from "react";
import { useRef } from "react";

/** A sheet dragged down further than this closes when the finger lifts. */
export const SHEET_CLOSE_PX = 72;
/** A finger that moves less than this has not started to drag the sheet. */
const SHEET_DRAG_SLOP = 8;

/** Whether a sheet dragged down by `distance` closes. */
export function sheetDragCloses(distance: number): boolean {
  return distance > SHEET_CLOSE_PX;
}

function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * Dragging a sheet down closes it. The handlers go on the sheet itself: a finger that goes
 * down, from anywhere on a sheet that is not scrolled, takes the sheet with it; past the
 * threshold lifting it closes the sheet, before it the sheet goes back. A touch that does not
 * move stays a tap on what is under it. With «riduci movimento» the sheet does not follow the
 * finger; the drag still closes it.
 */
export function useKoalaSheetDrag(onClose: () => void) {
  const drag = useRef<{ y: number; sheet: HTMLElement; moved: number } | null>(null);
  const release = (closes: boolean) => {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    current.sheet.removeAttribute("data-koala-sheet-dragging");
    // Closing keeps the sheet where the finger left it: the way out starts from there.
    current.sheet.style.translate = closes && current.moved > 0 ? "0 100%" : "";
    if (closes) onClose();
  };
  return {
    onTouchStart: (event: TouchEvent<HTMLElement>) => {
      const touch = event.touches[0];
      // The handlers may sit on a part of the sheet (its head): the whole sheet moves.
      const sheet =
        event.currentTarget.closest<HTMLElement>('[data-slot="sheet-content"]') ??
        event.currentTarget;
      const scroller =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-koala-sheet-scroll]")
          : null;
      // Scrolled content goes back up first; text being selected keeps its touch.
      if (!touch || event.touches.length !== 1 || (scroller && scroller.scrollTop > 0)) {
        drag.current = null;
        return;
      }
      drag.current = { y: touch.clientY, sheet, moved: 0 };
    },
    onTouchMove: (event: TouchEvent<HTMLElement>) => {
      const current = drag.current;
      const touch = event.touches[0];
      if (!current || !touch) return;
      const distance = touch.clientY - current.y;
      if (current.moved === 0 && distance < SHEET_DRAG_SLOP) {
        if (distance < -SHEET_DRAG_SLOP) drag.current = null;
        return;
      }
      current.moved = Math.max(0, distance);
      if (reducedMotion()) return;
      current.sheet.setAttribute("data-koala-sheet-dragging", "");
      current.sheet.style.translate = `0 ${current.moved}px`;
    },
    onTouchEnd: () => release(sheetDragCloses(drag.current?.moved ?? 0)),
    onTouchCancel: () => release(false),
  };
}

/** The small bar at the top of a sheet that says it can be dragged down. */
export function KoalaSheetHandle() {
  return (
    <div data-koala-sheet-handle="" aria-hidden="true">
      <span />
    </div>
  );
}

/** The round X of a sheet: it closes the window as its own «Cancel» does. */
export function KoalaSheetClose({ disabled = false }: { disabled?: boolean }) {
  const { t } = useLingui();
  return (
    <DialogClose
      aria-label={t`Close`}
      disabled={disabled}
      render={
        <Button variant="ghost" size="icon-sm" data-koala-glass="round" data-koala-sheet-close="" />
      }
    >
      <XIcon aria-hidden="true" />
    </DialogClose>
  );
}

/** The new agent's koala in its sheet or window. */
export function useKoalaNewAgentKoala(): number {
  // 92 on a phone and on a wide screen, so the whole sheet shows without scrolling (comparison,
  // point 5).
  return 92;
}
