import { expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("@rakazo/ui-web", () => ({ toast: { error: toastError } }));

import { showTeachInputFailure } from "./koala-teaching-capture";
import { TeachInputQueueFullError } from "./koala-teaching-input-queue";

it("tells the teacher when the input queue is full instead of reporting unconfirmed input", () => {
  showTeachInputFailure("skill", new TeachInputQueueFullError());
  showTeachInputFailure("skill", new Error("network"));
  expect(toastError.mock.calls.map(([message]) => message)).toEqual([
    expect.stringContaining("queue is full"),
    expect.stringContaining("could not be confirmed"),
  ]);
});
