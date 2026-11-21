// @vitest-environment jsdom
import { KOALA_COLORLESS_FUR } from "@rakazo/core";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KoalaCompanyFaceHandle } from "./koala-company-face.js";
import { KoalaCompanyFace, koalaCompanyFur } from "./koala-company-face.js";

/**
 * Koala fork, koala dell'azienda (21/11/2026), bozza di Leonardo v2: the company's koala is the
 * colored koala without a tile, with the sunglasses always on, and moves only when asked.
 */
const draw = (size: number, color?: string) => {
  document.body.innerHTML = renderToStaticMarkup(<KoalaCompanyFace size={size} color={color} />);
  return document.body.querySelector("svg")!;
};

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the company's koala", () => {
  it("wears the sunglasses over the koala's grid, the small ones below 28 px", () => {
    const big = draw(28, "#1CC3B0");
    expect(big.querySelector("g.kb-occhiali")?.getAttribute("data-koala-glasses")).toBe("");
    expect(big.querySelectorAll("g.kb-occhiali polygon")).toHaveLength(13);
    // The glasses are the last thing drawn, above the eyes.
    expect(big.lastElementChild?.getAttribute("class")).toBe("kb-occhiali");
    const small = draw(24, "#1CC3B0");
    expect(small.querySelector("g.kb-occhiali")?.getAttribute("data-koala-glasses")).toBe(
      "piccoli",
    );
    expect(small.querySelectorAll("g.kb-occhiali polygon")).toHaveLength(11);
  });

  it("keeps both eyes in one group, so they move together", () => {
    const svg = draw(40, "#1CC3B0");
    expect(svg.querySelectorAll("g.kb-occhi > g.koala-occhio")).toHaveLength(2);
    expect(svg.classList.contains("koala-boss")).toBe(true);
  });

  it("has no tile and takes the color; the palette's white is the neutral grey", () => {
    const svg = draw(40, "#1CC3B0");
    expect(svg.querySelector(":scope > rect")).toBeNull();
    expect(svg.getAttribute("data-color")).toBe("#1CC3B0");
    expect(koalaCompanyFur("#ffffff")).toBe(KOALA_COLORLESS_FUR);
    expect(koalaCompanyFur(undefined)).toBe(KOALA_COLORLESS_FUR);
    expect(draw(40, "#FFFFFF").getAttribute("data-color")).toBe(KOALA_COLORLESS_FUR);
  });

  it("plays once when asked, after the opening, and stops at the end", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const handle = createRef<KoalaCompanyFaceHandle>();
    act(() =>
      root.render(<KoalaCompanyFace size={28} color="#2A92FE" playOnMount handle={handle} />),
    );
    const svg = host.querySelector("svg")!;
    expect(svg.classList.contains("parte")).toBe(false);
    act(() => vi.advanceTimersByTime(400));
    expect(svg.classList.contains("parte")).toBe(true);
    const end = new Event("animationend");
    Object.defineProperty(end, "animationName", { value: "kb-occhiali" });
    act(() => {
      svg.dispatchEvent(end);
    });
    expect(svg.classList.contains("parte")).toBe(false);
    act(() => handle.current?.play());
    expect(svg.classList.contains("parte")).toBe(true);
    act(() => root.unmount());
  });
});
