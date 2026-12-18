import { BOT_COLOR_LIST, BotAvatarValueSchema } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { contrastRatio } from "../bot-avatar-colors.js";
import {
  cloudWhite,
  flameArt,
  flameLook,
  flameNotification,
  flames,
  flameValue,
  newFlameInput,
} from "./index.js";
import { widgetFlame } from "./widget.js";

it("keeps all 144 combinations across a save, including the last four shapes", () => {
  const values = new Set<string>();
  for (const [shape] of flames.entries()) {
    for (const { hex: color } of flames) {
      const raw = flameValue(shape, color);
      expect(flameLook(BotAvatarValueSchema.parse(raw), "agent")).toEqual({ shape, color });
      values.add(raw);
    }
  }
  expect(values.size).toBe(144);
});

it("uses all twelve profiles before a repeat and honors a manual choice on a space change", () => {
  const bots: { id: string; color: string }[] = [];
  for (let i = 0; i < 24; i++) {
    const look = { id: `agent-${i}`, identity: "unused", color: "#FFFFFF" };
    const next = newFlameInput(look, bots);
    expect(newFlameInput(look, [...bots].reverse())).toEqual(next);
    expect(next.id).toBe(look.id);
    bots.push(next);
  }
  const looks = bots.map(({ id, color }) => flameLook(color, id));
  for (const [shape, { hex }] of flames.entries()) {
    expect(looks.slice(0, 12)).toContainEqual({ shape, color: hex });
    expect(looks.filter((entry) => entry.shape === shape)).toHaveLength(2);
  }
  const manual = { ...bots[0]!, identity: "unused" };
  expect(newFlameInput(manual, bots)).toEqual(bots[0]);
});

it("uses the same profile for old and current indices and maps both legacy palettes", () => {
  expect(Array.from({ length: 8 }, (_, i) => flameLook(`#8B5CF6::shape_${i}`).shape)).toEqual([
    10, 4, 1, 2, 11, 3, 0, 6,
  ]);
  const palette = new Set<string>(flames.map(({ hex }) => hex));
  // The original white and the later slate belong to the same saved color slot.
  expect(flameLook("#FFFFFF", "agent")).toEqual(flameLook("#6C7782", "agent"));
  for (const { id, hex, previousHex } of BOT_COLOR_LIST) {
    const mapped = flameLook(hex, "agent");
    expect(palette.has(mapped.color)).toBe(true);
    expect(flameLook(id, "agent")).toEqual(mapped);
    if (previousHex) expect(flameLook(previousHex, "agent")).toEqual(mapped);
  }
  expect(palette.has(flameLook("#FFDB38").color)).toBe(true);
  for (let i = 0; i < 256; i++) {
    const id = `bot-${i}`;
    const fallback = flameLook("", id);
    expect(flameLook("data:image/png;base64,abc", id)).toEqual(fallback);
    expect(flameLook(`/api/v1/bot-avatars/space/bot/${"a".repeat(32)}`, id)).toEqual(fallback);
    expect(flameLook("broken", id)).toEqual(fallback);
    expect(flameLook("#8B5CF6::wear_book.rain.pilot", id)).toEqual(flameLook("#8B5CF6", id));
    expect(fallback.color).toBe(flames[fallback.shape]!.hex);
  }
});

it.each(["#123456", "#aB3", "#FFF", "#fff", "#000"])(
  "keeps a custom color %s across a shape change and in notifications",
  (hex) => {
    const look = flameLook(hex, "bot");
    expect(look.color).toBe(hex);
    const value = flameValue(11, look.color);
    const art = flameArt(value, "bot", 96);
    expect(art).toMatchObject({ shape: 11, color: hex });
    expect(contrastRatio(art.eyeColor, art.color)).toBeGreaterThanOrEqual(3);
    const svg = decodeURIComponent(flameNotification({ id: "bot", color: value }));
    expect(svg).toContain(`fill="${hex}"`);
    expect(svg).toContain(art.body);
    expect(svg).toContain(art.eyes);
  },
);

it("updates saved flame colors by slot, independently of a bot's chosen shape", () => {
  const previous = [
    "#AC5F70",
    "#557E6E",
    "#886C93",
    "#9E6864",
    "#797291",
    "#58799A",
    "#897440",
    "#697C52",
    "#437E89",
    "#9B6680",
    "#6C7782",
    "#2C8374",
  ];
  for (const [slot, hex] of previous.entries()) {
    const shape = (slot + 1) % previous.length;
    expect(flameLook(flameValue(shape, hex.toLowerCase()), "bot")).toEqual({
      shape,
      color: flames[slot]!.hex,
    });
  }
});

it("keeps all twelve silhouettes distinct with legible dark eyes at both sizes", () => {
  for (const size of [16, 24, 28, 32, 40, 96]) {
    const outlines = new Set<string>();
    for (const [shape, { hex }] of flames.entries()) {
      const art = flameArt(flameValue(shape, hex), "id", size);
      expect(art.units).toBe(size < 32 ? 24 : 32);
      expect(art.eyes.split("M")).toHaveLength(3);
      expect(art.eyeColor).toBe("#18191C");
      expect(contrastRatio(art.eyeColor, hex)).toBeGreaterThanOrEqual(4.5);
      if (hex === cloudWhite) {
        expect(contrastRatio(art.edge!, hex)).toBeGreaterThanOrEqual(3);
      } else {
        expect(art.edge).toBeUndefined();
      }
      outlines.add(art.body);
    }
    expect(outlines.size).toBe(12);
  }
});

it("publishes curved contours to existing polygon-only widgets", () => {
  for (const [shape, { hex }] of flames.entries()) {
    const { color, flame } = widgetFlame({ id: "agent", color: flameValue(shape, hex) });
    expect(color).toBe(hex);
    expect(flame.body).toHaveLength(1);
    expect(flame.eyes).toHaveLength(2);
    expect(flame.darkEyes).toBe(true);
    for (const outline of [...flame.body, ...flame.eyes]) {
      expect(outline.length).toBeGreaterThan(8);
      for (const point of outline) {
        expect(point).toHaveLength(2);
        expect(point.every((n) => n > 0 && n < 32)).toBe(true);
      }
    }
  }
  expect(widgetFlame({ id: "agent", color: "#fff" })).toMatchObject({
    color: "#ffffff",
    flame: { darkEyes: true, outline: true },
  });
});
