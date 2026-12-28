import type { SandboxProvider } from "@secondfire/adapter-kit";
import { createAdapterContext } from "@secondfire/adapter-kit";
import { abortableDelay } from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import { expect, it, vi } from "vitest";
import { teachingWindowTitle } from "./secondfire-teaching-window.js";

const computer = { id: "fixture", providerRef: "fixture", kind: "docker", botId: "bot" };
const context = createAdapterContext({ spaceId: "space", userId: "teacher" }, "bot", "test");

it("bounds a title request even if the provider ignores cancellation and skips full observation", async () => {
  vi.useFakeTimers();
  try {
    const act = vi.fn(() => deferred().promise);
    const observe = vi.fn();
    const result = teachingWindowTitle(
      { act, observe } as unknown as SandboxProvider,
      computer,
      context,
    );
    const timeout = expect(result).rejects.toThrow("Teaching snapshot timed out.");
    await vi.advanceTimersByTimeAsync(3_000);
    await timeout;
    expect(observe).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("uses the same short deadline for a slow fallback", async () => {
  vi.useFakeTimers();
  try {
    const act = vi.fn(async () => {
      await abortableDelay(2_900);
      return { completed: 0 };
    });
    const observe = vi.fn(() => deferred().promise);
    const result = teachingWindowTitle(
      { act, observe } as unknown as SandboxProvider,
      computer,
      context,
    );
    const timeout = expect(result).rejects.toThrow("Teaching snapshot timed out.");
    await vi.advanceTimersByTimeAsync(3_000);
    await timeout;
    expect(observe).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("records no snapshot when Docker reads no window title", async () => {
  const act = vi.fn(async () => ({ completed: 0, windowTitle: null }));
  const observe = vi.fn();
  await expect(
    teachingWindowTitle({ act, observe } as unknown as SandboxProvider, computer, context),
  ).resolves.toBeUndefined();
  expect(observe).not.toHaveBeenCalled();
});

it("reads a captured screen only from a full observation without a window title", async () => {
  const act = vi.fn(async () => ({ completed: 0 }));
  const observe = vi.fn(async () => ({ image: new Uint8Array(), width: 1, height: 1 }));
  await expect(
    teachingWindowTitle({ act, observe } as unknown as SandboxProvider, computer, context),
  ).resolves.toBe("screen captured");
  expect(observe).toHaveBeenCalledTimes(1);
});
