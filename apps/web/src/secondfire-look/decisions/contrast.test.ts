// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { contrastRatio } from "@secondfire/core";
import { renderTokensCss, UI_THEME_PRESETS } from "@secondfire/ui-tokens";
import { beforeAll, expect, it } from "vitest";

// jsdom resolves a color-mix in sRGB to fractional channels, other colors to bytes.
function hex(color: string) {
  const scale = color.startsWith("color(srgb ") ? 255 : 1;
  const channels = color.match(/[\d.]+/g) ?? [];
  expect(channels).toHaveLength(3);
  return channels
    .map((value) =>
      Math.round(Number(value) * scale)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
}

const root = document.documentElement;
const sample = document.createElement("section");

beforeAll(() => {
  const { resolve } = createRequire(import.meta.url);
  const load = (name: string) => readFileSync(resolve(name), "utf8");
  const style = document.createElement("style");
  style.textContent = [
    renderTokensCss(),
    load("@secondfire/secondfire-brand/look.css"),
    load("../frame/look-frame.css"),
    load("./decide.css"),
    load("./revise.css"),
  ].join("\n");
  document.head.append(style);
  root.dataset.look = "new";
  sample.innerHTML = `
    <div class="look-revise"><div class="look-revise-layout"><form><p role="alert"></p></form></div></div>
    <div class="look-menu look-menu-later">
      <div role="menuitem" data-disabled><time class="look-deadline"></time></div>
      <div role="menuitem" data-disabled data-highlighted><time class="look-deadline"></time></div>
    </div>`;
  document.body.append(sample);
  return () => {
    sample.remove();
    style.remove();
    delete root.dataset.look;
    delete root.dataset.theme;
    delete root.dataset.uiTheme;
  };
});

it.each(UI_THEME_PRESETS)("keeps draft alerts and menu deadlines readable in $id", ({ id }) => {
  if (id === "default") delete root.dataset.uiTheme;
  else root.dataset.uiTheme = id;
  for (const mode of ["light", "dark"]) {
    root.dataset.theme = mode;
    for (const [label, surface] of [
      ["p", "form"],
      ["time", ".look-menu"],
      ["[data-highlighted] time", "[data-highlighted]"],
    ] as const) {
      const ink = getComputedStyle(sample.querySelector(label)!).color;
      const paper = getComputedStyle(sample.querySelector(surface)!).backgroundColor;
      expect
        .soft(contrastRatio(hex(ink), hex(paper)), `${mode} ${label}`)
        .toBeGreaterThanOrEqual(4.5);
    }
  }
});
