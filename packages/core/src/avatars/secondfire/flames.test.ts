import { BOT_COLOR_LIST, BotAvatarValueSchema } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { contrastRatio } from "../bot-avatar-colors.js";
import {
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

it("uses distinct compact and large silhouettes with white eyes and a clear baseline in both themes", () => {
  for (const size of [16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 64, 72, 92, 96]) {
    const outlines = new Set<string>();
    for (const [shape, { hex }] of flames.entries()) {
      const art = flameArt(flameValue(shape, hex), "id", size);
      expect(art.units).toBe(size < 32 ? 24 : 32);
      expect(art.eyes.split("M")).toHaveLength(3);
      expect(art.eyeColor).toBe("#FFFFFF");
      expect(art.edge).toBeUndefined();
      expect(contrastRatio(art.eyeColor, hex)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#18191C", hex)).toBeGreaterThanOrEqual(3.8);
      expect(art.body).toContain(String(art.units - 1));
      outlines.add(art.body);
    }
    expect(outlines.size).toBe(12);
  }
});

it("publishes both flames of Archive and the actual cut eyes to the home widget", () => {
  for (const [shape, { hex }] of flames.entries()) {
    const { color, flame } = widgetFlame({ id: "agent", color: flameValue(shape, hex) });
    expect(color).toBe(hex);
    expect(flame.body).toHaveLength(shape === 5 ? 2 : 1);
    expect(flame.body.flat().every(([x, y]) => Number.isInteger(x) && Number.isInteger(y))).toBe(
      true,
    );
    expect(Math.max(...flame.body.flat().map((point) => point[1]!))).toBe(31);
    expect(flame.eyes).toHaveLength(2);
    expect(flame.eyes[0]).toHaveLength(6);
    expect(flame.eyes[1]).toEqual(flame.eyes[0]!.map(([x, y]) => [x! + 8, y]));
  }
  expect(widgetFlame({ id: "agent", color: "#fff" })).toMatchObject({
    color: "#ffffff",
    flame: { darkEyes: true, outline: true },
  });
});
