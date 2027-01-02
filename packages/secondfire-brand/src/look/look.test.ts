import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { UI_THEME_PRESETS, webTokensForTheme } from "@secondfire/ui-tokens";
import { describe, expect, it } from "vitest";
import type { LookColors } from "./look.js";
import { lookFor, lookTokens } from "./look.js";
import { renderLookCss } from "./look-css.js";

type Rgb = readonly [number, number, number];

function layer(color: string, under: Rgb): Rgb {
  const channels = color.startsWith("#")
    ? [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16))
    : (color.match(/[\d.]+/g) ?? []).map(Number);
  const [r = 0, g = 0, b = 0, numAlpha = 1] = channels;
  const alpha = /^#[0-9a-f]{8}$/i.test(color)
    ? Number.parseInt(color.slice(7, 9), 16) / 255
    : numAlpha;
  const mix = (over: number, base: number) => over * alpha + base * (1 - alpha);
  return [mix(r, under[0]), mix(g, under[1]), mix(b, under[2])];
}

function luminance([r, g, b]: Rgb) {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** Contrast of a text on planes laid one over the other, bottom first. */
function contrast(text: string, ...planes: string[]) {
  const ground = planes.reduce<Rgb>((under, plane) => layer(plane, under), [0, 0, 0]);
  const [high, low] = [luminance(layer(text, ground)), luminance(ground)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

/** Each text colour with the planes it is written on. */
const written: [keyof LookColors, (keyof LookColors)[][]][] = [
  ["text", [["frame"], ["page"], ["tile"], ["tileTop"], ["raised"], ["raisedStrong"], ["bubble"]]],
  ["textSoft", [["frame"], ["page"], ["tile", "sheen"], ["tileTop"], ["raised"], ["field"]]],
  ["textFaint", [["frame"], ["page"], ["tile", "sheen"], ["tileTop"]]],
  ["decideText", [["decide"], ["decideHover"]]],
  [
    "needsYou",
    [
      ["frame", "needsYouFill"],
      ["tile", "needsYouFill"],
      ["tile", "needsYouGlow"],
    ],
  ],
  ["remove", [["page"], ["tile"], ["tile", "removeFill"]]],
  ["done", [["page"], ["tile"]]],
];

describe.each(["dark", "light"] as const)("the look in %s", (appearance) => {
  const look = lookFor(appearance);

  it("keeps every text at 4.5:1 or more on the planes it is written on", () => {
    const poor = written.flatMap(([text, grounds]) =>
      grounds
        .map((planes) => ({
          on: `${text} on ${planes.join(" + ")}`,
          ratio: contrast(look[text], ...planes.map((plane) => look[plane])),
        }))
        .filter(({ ratio }) => ratio < 4.5),
    );
    expect(poor).toEqual([]);
  });

  it("keeps the shared components readable too", () => {
    const tokens = lookTokens(appearance);
    const pairs = [
      [tokens.mutedForeground, tokens.background, tokens.accent],
      [tokens.faintForeground, tokens.background],
      [tokens.faintForeground, tokens.popover],
      [tokens.link, tokens.background],
      [tokens.link, tokens.card],
      [tokens.warning, tokens.background],
      [tokens.chatUserForeground, tokens.chatUser],
    ];
    const poor = pairs.filter(
      ([text, ...planes]) => contrast(text ?? "", ...planes.map((plane) => plane ?? "")) < 4.5,
    );
    expect(poor).toEqual([]);
  });

  it("shows keyboard focus at 3:1 or more on every plane", () => {
    for (const plane of ["frame", "page", "tile", "raised"] as const) {
      expect(contrast(look.focus, look[plane])).toBeGreaterThanOrEqual(3);
    }
  });
});

it("serves the stylesheet rendered from these values", () => {
  const onDisk = readFileSync(fileURLToPath(new URL("./look.css", import.meta.url)), "utf8");
  expect(onDisk).toBe(renderLookCss());
});

it("keeps the Secondfire palette and radius on the default theme only", () => {
  const css = renderLookCss();
  const shared = css.split('html[data-look="new"][data-theme] {')[1]?.split("}")[0] ?? "";
  expect(shared).not.toContain("--radius:");
  expect(shared).not.toContain("--background:");
  expect(css).toContain(
    'html[data-look="new"]:not([data-ui-theme])[data-theme] {\n    --radius: 10px;',
  );
  expect(css).toContain('html[data-look="new"]:not([data-ui-theme])[data-theme="light"]');
  expect(css).toContain('html[data-look="new"]:not([data-ui-theme])[data-theme="dark"]');
  expect(css).toContain("--background: #f6f6f7;");
  expect(css).toContain("--background: #18181b;");
  expect(css).toContain("--look-frame: #e9e9ec;");
  expect(css).toContain("--look-frame: #0e0e10;");
  const chosen = css.split('html[data-look="new"][data-ui-theme] {')[1]?.split("}")[0] ?? "";
  expect(chosen).toContain("--look-frame: var(--sidebar);");
  expect(chosen).toContain("--look-page: var(--background);");
  expect(chosen).not.toContain("--background:");
  expect(chosen).not.toContain("--radius:");
});

it("supplies every default palette color to selected themes, including custom ones", () => {
  const css = renderLookCss();
  const palette = (selector: string): string[] => {
    const block = css.split(`html[data-look="new"]${selector} {`)[1]?.split("}")[0] ?? "";
    return block.match(/--look-[\w-]+(?=:)/g) ?? [];
  };
  const chosen = palette("[data-ui-theme]");
  for (const mode of ["light", "dark"]) {
    const preset = palette(`:not([data-ui-theme])[data-theme="${mode}"]`);
    expect(preset.length).toBeGreaterThan(0);
    expect(preset.filter((name) => !chosen.includes(name))).toEqual([]);
  }
});

it.each(UI_THEME_PRESETS.filter(({ id }) => id !== "default"))(
  "keeps chat titles and request text readable on the $id frame",
  ({ id }) => {
    const css = renderLookCss();
    const lightFrame = css
      .split(
        'html[data-look="new"][data-ui-theme]:not([data-ui-theme="custom"])[data-theme="light"] {',
      )[1]
      ?.split("}")[0];
    const headingAlpha =
      Number(lightFrame?.match(/--look-frame-heading: .*foreground\) (\d+)%/)?.[1]) / 100;
    const warningMix =
      Number(lightFrame?.match(/--look-frame-request: .*warning\) (\d+)%/)?.[1]) / 100;
    for (const mode of ["light", "dark"] as const) {
      const tokens = webTokensForTheme(id, mode);
      const frame = layer(tokens.sidebar, [0, 0, 0]);
      const page = layer(tokens.background, frame);
      const warning = layer(tokens.warning, frame);
      const fg = layer(tokens.foreground, frame);
      const mix = (left: Rgb, right: Rgb, alpha: number) =>
        left.map((channel, i) => channel * alpha + (right[i] ?? 0) * (1 - alpha)).join(", ");
      const title =
        mode === "light" ? `rgba(${fg.join(", ")}, ${headingAlpha})` : tokens.faintForeground;
      const requestFill = `rgb(${mix(warning, page, 0.15)})`;
      const request = mode === "light" ? `rgb(${mix(warning, fg, warningMix)})` : tokens.warning;
      expect(contrast(title, tokens.sidebar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(request, tokens.sidebar, requestFill)).toBeGreaterThanOrEqual(4.5);
    }
  },
);
