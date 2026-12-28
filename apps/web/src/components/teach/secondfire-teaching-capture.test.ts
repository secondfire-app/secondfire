// @vitest-environment jsdom

import { expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("@secondfire/ui-web", () => ({ toast: { error: toastError } }));

import { captureTeachGestures, showTeachInputFailure } from "./secondfire-teaching-capture";
import { TeachInputQueueFullError } from "./secondfire-teaching-input-queue";

it("tells the teacher when the input queue is full instead of reporting unconfirmed input", () => {
  showTeachInputFailure("skill", new TeachInputQueueFullError());
  showTeachInputFailure("skill", new Error("network"));
  expect(toastError.mock.calls.map(([message]) => message)).toEqual([
    expect.stringContaining("queue is full"),
    expect.stringContaining("could not be confirmed"),
  ]);
});

it("marks a physical wheel point with the connected desktop scale for recording", async () => {
  const target = document.createElement("div");
  target.getBoundingClientRect = () => new DOMRect(5, 57, 1280, 800);
  const dispatch = vi.fn(async () => {});
  const release = captureTeachGestures(target, "bot", "lesson", 2560, 1600, dispatch);
  try {
    target.dispatchEvent(new WheelEvent("wheel", { clientX: 1139, clientY: 741, deltaY: 160 }));
    await vi.waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          gestures: [expect.objectContaining({ kind: "scroll", x: 2268, y: 1368, screenScale: 2 })],
        }),
        expect.any(AbortSignal),
      ),
    );
  } finally {
    release();
  }
});
