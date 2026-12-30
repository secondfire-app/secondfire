// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { watchLookMotion } from "./motion";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("follows reduced motion even when a hidden frame becomes visible, then detaches", () => {
  const preference = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => preference);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const root = document.documentElement;
  const leave = watchLookMotion();
  expect(root.dataset.lookMotion).toBe("on");
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(root.dataset.lookMotion).toBe("hidden");
  preference.matches = true;
  preference.dispatchEvent(new Event("change"));
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(root.dataset.lookMotion).toBe("reduced");
  preference.matches = false;
  preference.dispatchEvent(new Event("change"));
  expect(root.dataset.lookMotion).toBe("on");
  leave();
  preference.dispatchEvent(new Event("change"));
  document.dispatchEvent(new Event("visibilitychange"));
  expect(root.dataset.lookMotion).toBeUndefined();
});

it("finishes only entrances before a press reaches the control", () => {
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const log: string[] = [];
  const animations = [
    "look-list-in",
    "look-tiles-in",
    "look-shine",
    "look-blink",
    "look-arrive",
  ].map((animationName) => ({ animationName, finish: () => log.push(animationName) }));
  Object.defineProperty(document, "getAnimations", { value: () => animations, configurable: true });
  const button = document.createElement("button");
  document.body.append(button);
  button.addEventListener("pointerdown", () => log.push("press"));
  const leave = watchLookMotion();
  try {
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(log).toEqual(["look-list-in", "look-tiles-in", "look-arrive", "press"]);
    leave();
    button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(log).toEqual(["look-list-in", "look-tiles-in", "look-arrive", "press", "press"]);
  } finally {
    button.remove();
    Reflect.deleteProperty(document, "getAnimations");
  }
});
