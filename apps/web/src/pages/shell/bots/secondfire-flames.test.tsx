// @vitest-environment jsdom
import { flameArt, flameValue } from "@secondfire/core";
import { Flame } from "@secondfire/secondfire-brand/web";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function preview(shape: number, paused = false, color = "#123456") {
  act(() =>
    root.render(
      <Flame color={flameValue(shape, color)} size={96} moving preview paused={paused} />,
    ),
  );
}
function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

it("replaces the previous animated shape immediately even while the preview is paused", () => {
  preview(0);
  advance(120);
  expect(container.querySelector("clipPath")).toBeTruthy();
  preview(1, true);
  expect(container.querySelector("path")?.getAttribute("d")).toBe(
    flameArt(flameValue(1, "#123456"), "", 96).body,
  );
  expect(vi.getTimerCount()).toBe(0);
});

it("ignites on arrival and a changed shape, never on a color change", () => {
  preview(0);
  advance(480);
  expect(vi.getTimerCount()).toBe(0);
  preview(0, false, "#123");
  expect(vi.getTimerCount()).toBe(0);
  const face = () => container.querySelector('path[fill="#123"]')?.getAttribute("d");
  const original = face();
  expect(original).toBeTruthy();
  preview(1, false, "#123");
  expect(container.querySelector("clipPath")).toBeTruthy();
  advance(120);
  expect(face()).toBe(original);
  const clip = () => container.querySelector("clipPath path")?.getAttribute("d");
  const early = clip();
  expect(early).toBeTruthy();
  advance(90);
  expect(clip()).not.toBe(early);
  expect(face()).toBe(flameArt(flameValue(1, "#123"), "", 96).body);
  advance(240);
  expect(clip()).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it("skips unfinished profiles when picking several in quick succession", () => {
  preview(0);
  advance(480);
  preview(2);
  advance(60);
  preview(5);
  const target = flameArt(flameValue(5, "#123456"), "", 96).body;
  expect(container.querySelector('path[fill="#123456"]')?.getAttribute("d")).toBe(target);
  advance(480);
  expect(container.querySelector("clipPath")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("shares a clock, stops when work finishes and cancels motion on reduced motion", () => {
  const roster = (activity: "working" | "idle" | "thinking", moving = true) => {
    act(() =>
      root.render(
        ["a", "b", "c"].map((id) => (
          <Flame
            key={id}
            color=""
            identity={id}
            size={32}
            moving={moving}
            paused={false}
            activity={activity}
          />
        )),
      ),
    );
  };
  roster("idle");
  expect(vi.getTimerCount()).toBe(0);
  roster("working");
  advance(150);
  expect(vi.getTimerCount()).toBe(1);
  expect(container.querySelector("g[transform]")).toBeTruthy();
  roster("idle");
  advance(180);
  expect(vi.getTimerCount()).toBe(1);
  advance(400);
  expect(vi.getTimerCount()).toBe(0);
  roster("thinking");
  advance(100);
  roster("thinking", false);
  expect(vi.getTimerCount()).toBe(0);
  expect(container.querySelector("g[transform]")).toBeNull();
});
