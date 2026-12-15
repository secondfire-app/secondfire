// @vitest-environment jsdom
import { loadMorbideMotion, morbideState, morbideStill, morbideValue } from "@rakazo/core";
import { Morbide } from "@rakazo/koala-brand/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

it("replaces the previous animated shape immediately even while the preview is paused", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const container = document.createElement("div");
  const root = createRoot(container);
  const preview = (shape: number, paused: boolean) => (
    <Morbide color={morbideValue(shape, "#123456")} size={96} moving preview paused={paused} />
  );
  const body = () => container.querySelector("path")?.getAttribute("d");
  try {
    const { pose } = await loadMorbideMotion();
    act(() => root.render(preview(0, false)));
    await vi.dynamicImportSettled();
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(body()).toBe(pose(0, morbideState("idle", "idle"), 0).body);

    act(() => root.render(preview(1, true)));
    expect(body()).toBe(morbideStill(1, 96).body);
  } finally {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
