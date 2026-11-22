import type { RefObject } from "react";
import { useEffect } from "react";

/** The space left between the pressed message and the sheet's top edge. */
const LIFT_GAP = 12;
/** Less than this is not worth a move. */
const LIFT_SLACK = 0.5;
/** The sheet is gone this long after it starts to leave; the chat is back by then at the latest. */
const LIFT_BACK_MS = 450;

/**
 * How far the chat scrolls at this moment so the pressed message ends just above the sheet:
 * further down while the sheet covers the message, back up (never past where it started, so
 * never more than `scrolled`) once the sheet has left room.
 */
export function liftStep(rowBottom: number, sheetTop: number, scrolled: number): number {
  const cover = rowBottom + LIFT_GAP - sheetTop;
  if (cover > LIFT_SLACK) return cover;
  if (cover < -LIFT_SLACK && scrolled > 0) return -Math.min(scrolled, -cover);
  return 0;
}

/** A chat whose sheet is leaving: finishing it at once puts the chat back where it was. */
const leaving = new WeakMap<HTMLElement, () => void>();

/**
 * Koala, rispondere dal telefono: while the sheet of a message's commands is open, the chat
 * scrolls by what the sheet would cover of the pressed message, so the message stays in view
 * above it; a message taller than the room left shows its end. The last message has nothing
 * under it to scroll: the chat is given that much room at its end for as long as the sheet is
 * there.
 *
 * It is the chat's own scroll, as when the keyboard opens, and nothing else: no shift, no
 * opacity and no clipping on the chat or around it. Those were tried first (ritocco D,
 * 22/11/2026) and on the owner's iPhone the chat behind the sheet was not drawn at all.
 *
 * The sheet's edge is followed at every frame while the sheet is open and while it leaves, not
 * measured once when it opens. The page keeps moving after that: the sheet is still rising,
 * the field loses the focus to it and gets shorter, the keyboard leaves, the «NUOVO» line or a
 * picture arrives. Measured once, the message ended under the sheet (ritocco A).
 */
export function useKoalaSheetLift(
  open: boolean,
  anchor: HTMLElement | null,
  sheet: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const row = anchor?.closest<HTMLElement>("[data-message-id]");
    const chat = row?.closest<HTMLElement>("[data-koala-transcript-scroll]");
    if (!row || !chat) return;
    // A sheet that was still leaving this chat is finished first: the room is measured clean.
    leaving.get(chat)?.();
    const ownPadding = chat.style.paddingBottom;
    const padding = Number.parseFloat(getComputedStyle(chat).paddingBottom) || 0;
    let frame = 0;
    let scrolled = 0;
    let room = 0;

    const follow = () => {
      frame = requestAnimationFrame(follow);
      const popup = sheet.current;
      if (!popup?.isConnected || !row.isConnected) return;
      const step = liftStep(
        row.getBoundingClientRect().bottom,
        popup.getBoundingClientRect().top,
        scrolled,
      );
      if (step === 0) return;
      const from = chat.scrollTop;
      if (step < 0) {
        // On the way back the room that was lent goes with the scroll, at the same moment. A
        // chat that was at its end is then at its end at every step: it never looks scrolled
        // away, so it goes on following its last message when the sheet is gone.
        chat.scrollTop = from + step;
        const back = from - chat.scrollTop;
        scrolled = Math.max(0, scrolled - back);
        if (room > 0) {
          room = Math.max(0, room - back);
          chat.style.paddingBottom = room > 0 ? `${padding + room}px` : ownPadding;
        }
        return;
      }
      // The last messages have nothing below them: the chat gets the room it lacks, and never
      // more than a screen of it.
      const short = from + step - (chat.scrollHeight - chat.clientHeight);
      if (short > LIFT_SLACK && room + short <= window.innerHeight) {
        room += short;
        chat.style.paddingBottom = `${padding + room}px`;
      }
      chat.scrollTop = from + step;
      scrolled += Math.max(0, chat.scrollTop - from);
    };
    const restore = () => {
      cancelAnimationFrame(frame);
      leaving.delete(chat);
      // What is still lent goes back in one move: first the scroll, then the room under it.
      if (scrolled > 0) chat.scrollTop -= scrolled;
      scrolled = 0;
      if (room > 0) chat.style.paddingBottom = ownPadding;
      room = 0;
    };
    follow();

    return () => {
      // The sheet goes down and the chat follows its edge back; then, or as soon as the sheet
      // is gone, the chat is left exactly as it was found.
      const timer = setTimeout(restore, LIFT_BACK_MS);
      leaving.set(chat, () => {
        clearTimeout(timer);
        restore();
      });
    };
  }, [open, anchor, sheet]);
}
