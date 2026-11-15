// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KoalaChatViewport } from "./koala-chat-viewport";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let viewport: EventTarget & { height: number; offsetTop: number; scale: number };
let media: EventTarget & { matches: boolean };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  viewport = Object.assign(new EventTarget(), { height: 852, offsetTop: 0, scale: 1 });
  media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("matchMedia", () => media);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
function render() {
  act(() =>
    root.render(
      <KoalaChatViewport aria-label="Chat">
        <header>Koala</header>
        <section>Conversation</section>
        <footer>Composer</footer>
      </KoalaChatViewport>,
    ),
  );
  return container.querySelector("main")!;
}
it("follows viewport resize and scroll, including a nonzero offset, then restores on close", () => {
  const main = render();
  act(() => {
    viewport.height = 440;
    viewport.offsetTop = 72;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("440px");
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("72px");
  act(() => {
    viewport.offsetTop = 116;
    viewport.dispatchEvent(new Event("scroll"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("116px");
  act(() => {
    viewport.height = 852;
    viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("852px");
  expect(main.style.getPropertyValue("--koala-viewport-top")).toBe("0px");
});
it("leaves wide screens unchanged and removes listeners on breakpoint changes and unmount", () => {
  media.matches = false;
  const add = vi.spyOn(viewport, "addEventListener");
  const remove = vi.spyOn(viewport, "removeEventListener");
  const main = render();
  expect(main.getAttribute("style")).toBeNull();
  expect(add).not.toHaveBeenCalled();
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  expect(add).toHaveBeenCalledTimes(2);
  act(() => {
    media.matches = false;
    media.dispatchEvent(new Event("change"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("");
  expect(remove).toHaveBeenCalledTimes(2);
  act(() => {
    media.matches = true;
    media.dispatchEvent(new Event("change"));
  });
  act(() => root.unmount());
  expect(remove).toHaveBeenCalledTimes(4);
});
it("keeps native pinch zoom and works without the visual viewport API", () => {
  const main = render();
  act(() => {
    viewport.scale = 2;
    viewport.height = 220;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(main.style.getPropertyValue("--koala-viewport-height")).toBe("852px");
  act(() => root.unmount());
  root = createRoot(container);
  vi.stubGlobal("visualViewport", undefined);
  expect(render().getAttribute("style")).toBeNull();
});
