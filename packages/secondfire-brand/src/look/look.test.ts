import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { LookColors } from "./look.js";
import { lookFor, lookTokens } from "./look.js";
import { renderLookCss } from "./look-css.js";

type Rgb = readonly [number, number, number];

function layer(color: string, under: Rgb): Rgb {
  const channels = color.startsWith("#")
    ? [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16))
    : (color.match(/[\d.]+/g) ?? []).map(Number);
  const [r = 0, g = 0, b = 0, alpha = 1] = channels;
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
