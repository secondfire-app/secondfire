// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useMinute } from "../hooks";

function Clock({ active }: { active: boolean }) {
  const at = useMinute(active);
  return <span>{at.getHours() * 60 + at.getMinutes()}</span>;
}

it("ticks at the next minute, rests in the background and catches up on return", () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date(2026, 11, 30, 20, 59, 50));
  const node = document.createElement("div");
  const root = createRoot(node);
  const render = (active: boolean) => act(() => root.render(<Clock active={active} />));
  const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  try {
    render(true);
    advance(9_999);
    expect(Number(node.textContent)).toBe(20 * 60 + 59);
    advance(1);
    expect(Number(node.textContent)).toBe(21 * 60);
    advance(60_000);
    expect(Number(node.textContent)).toBe(21 * 60 + 1);
    render(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(new Date(2026, 11, 30, 23, 59, 59));
    render(true);
    expect(Number(node.textContent)).toBe(23 * 60 + 59);
    advance(1_000);
    expect(node.textContent).toBe("0");
  } finally {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
