// @vitest-environment jsdom
import { act, useRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaMoreBelow } from "./koala-more-below";

/**
 * Koala fork, barra dell'owner (22/11/2026). On the owner's phone the list ended, to the eye,
 * after the fifth agent: the sixth agent, the group «Tutto il team» and the teams were under the
 * list's edge, and the fade at the bottom erased the row that was cut. A key over the edge says
 * that the list goes on, and a tap brings the rest up.
 */
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

/** A list 400 tall with `content` of rows in it, scrolled to `top`. */
function Sidebar({ content, top = 0 }: { content: number; top?: number }) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <>
      <div
        data-list=""
        ref={(node) => {
          list.current = node;
          if (!node) return;
          Object.defineProperty(node, "clientHeight", { configurable: true, value: 400 });
          Object.defineProperty(node, "scrollHeight", { configurable: true, value: content });
          node.scrollTop = top;
          node.scrollBy = vi.fn() as unknown as typeof node.scrollBy;
        }}
      />
      <KoalaMoreBelow list={list} />
    </>
  );
}
const key = () => host.querySelector<HTMLButtonElement>("[data-koala-more-below]");
const list = () => host.querySelector<HTMLDivElement>("[data-list]")!;

describe("the key that says the list goes on", () => {
  it("is there when rows are under the list's edge", async () => {
    await act(async () => root.render(<Sidebar content={640} />));
    expect(key()?.textContent).toBe("More below");
  });

  it("is not there when the whole list is in view", async () => {
    await act(async () => root.render(<Sidebar content={400} />));
    expect(key()).toBeNull();
    // Less than half a row under the edge is not worth a key.
    await act(async () => root.render(<Sidebar content={420} />));
    expect(key()).toBeNull();
  });

  it("goes away at the end of the list and comes back when the person scrolls up", async () => {
    await act(async () => root.render(<Sidebar content={640} />));
    await act(async () => {
      list().scrollTop = 240;
      list().dispatchEvent(new Event("scroll"));
    });
    expect(key()).toBeNull();
    await act(async () => {
      list().scrollTop = 0;
      list().dispatchEvent(new Event("scroll"));
    });
    expect(key()).not.toBeNull();
  });

  it("brings the rest up with a tap", async () => {
    await act(async () => root.render(<Sidebar content={640} />));
    await act(async () => key()?.click());
    expect(list().scrollBy).toHaveBeenCalledWith({ top: 320, behavior: "smooth" });
  });
});
