import { t } from "@lingui/core/macro";
import type { TeachGesture, TeachInputBatch } from "@secondfire/contracts";
import { mapTeachPointer, modelScreenScale, teachCaptureKey } from "@secondfire/core";
import { toast } from "@secondfire/ui-web";
import { enqueueTeachGesture, TeachInputQueueFullError } from "./secondfire-teaching-input-queue";

// An Escape inside one of these belongs to that popup, not to the demo.
const POPUP_SELECTOR = "[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']";

export function captureTeachGestures(
  target: HTMLDivElement,
  botId: string,
  skillId: string,
  width: number,
  height: number,
  dispatch: (batch: TeachInputBatch, signal: AbortSignal) => Promise<unknown>,
) {
  const scale = modelScreenScale({ width, height });
  function send(gesture: TeachGesture) {
    if (scale === 2 && "x" in gesture) gesture.screenScale = scale;
    void enqueueTeachGesture(botId, skillId, gesture, dispatch).catch((error: unknown) =>
      showTeachInputFailure(skillId, error),
    );
  }

  function pointerAt(event: MouseEvent) {
    return mapTeachPointer(event.clientX, event.clientY, target.getBoundingClientRect(), {
      width,
      height,
    });
  }

  // The computer has only left and right buttons, and one mouse: only the pointer that pressed
  // a supported button may move or release it. Middle and side buttons are not captured.
  let pressed: { id: number; button: "left" | "right" } | null = null;

  function onPointerDown(event: PointerEvent) {
    event.preventDefault();
    const button = event.button === 0 ? "left" : event.button === 2 ? "right" : null;
    if (!button || pressed) return;
    pressed = { id: event.pointerId, button };
    target.setPointerCapture(event.pointerId);
    const { x, y } = pointerAt(event);
    send({ kind: "pointer", type: "down", x, y, button });
  }

  function onPointerMove(event: PointerEvent) {
    if (pressed?.id !== event.pointerId) return;
    event.preventDefault();
    // Releasing the pressed button while another stays held fires pointermove, not pointerup.
    if (!(event.buttons & (pressed.button === "left" ? 1 : 2))) {
      release(event);
      return;
    }
    const { x, y } = pointerAt(event);
    send({ kind: "pointer", type: "move", x, y, button: pressed.button });
  }

  function onPointerUp(event: PointerEvent) {
    event.preventDefault();
    if (pressed?.id === event.pointerId) release(event);
  }

  function release(event: PointerEvent) {
    if (!pressed) return;
    const { button } = pressed;
    pressed = null;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
    const { x, y } = pointerAt(event);
    send({ kind: "pointer", type: "up", x, y, button });
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    // A mostly sideways wheel or trackpad swipe scrolls left or right.
    const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const delta = sideways ? event.deltaX : event.deltaY;
    const direction = sideways ? (delta < 0 ? "left" : "right") : delta < 0 ? "up" : "down";
    const amount = Math.min(20, Math.max(1, Math.round(Math.abs(delta) / 80) || 1));
    // The computer scrolls what is under the same point on its screen.
    const { x, y } = pointerAt(event);
    send({ kind: "scroll", direction, amount, x, y });
  }

  function onKeyDown(event: KeyboardEvent) {
    // Keys aimed at page controls (the Stop teaching button, dialogs) must keep working;
    // only keystrokes with no other target belong to the demo.
    if (
      event.target instanceof HTMLElement &&
      event.target.closest("button, input, textarea, select, a, [contenteditable]")
    ) {
      return;
    }
    if (
      event.key === "Escape" &&
      event.target instanceof HTMLElement &&
      event.target.closest(POPUP_SELECTOR)
    ) {
      return;
    }
    const key = teachCaptureKey(event.key, event);
    if (!key) return;
    event.preventDefault();
    send({
      kind: "key",
      key,
      ...(event.shiftKey && key.length > 1 ? { modifiers: ["Shift"] } : {}),
    });
  }

  function onContextMenu(event: Event) {
    event.preventDefault();
  }

  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  target.addEventListener("pointerup", onPointerUp);
  target.addEventListener("pointercancel", onPointerUp);
  target.addEventListener("wheel", onWheel, { passive: false });
  target.addEventListener("contextmenu", onContextMenu);
  // Capture phase, so the overlay marks a recorded key as handled before the page's own
  // handlers run: the computer window closes on an Escape that is not yet prevented.
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerUp);
    target.removeEventListener("pointercancel", onPointerUp);
    target.removeEventListener("wheel", onWheel);
    target.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("keydown", onKeyDown, true);
  };
}

export function showTeachInputFailure(skillId: string, error: unknown) {
  toast.error(
    error instanceof TeachInputQueueFullError
      ? t`The recording input queue is full. Wait a moment, then repeat the last action.`
      : t`Some recording input could not be confirmed. Check the computer before trying again.`,
    { id: `teach-input-${skillId}` },
  );
}
