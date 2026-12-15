import { BOT_COLOR_LIST, BotAvatarValueSchema } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { resolvePersonaColorDef } from "../bot-avatar-colors.js";
import {
  morbideColors,
  morbideLook,
  morbideNames,
  morbideNotification,
  morbideState,
  morbideStill,
  morbideValue,
} from "./index.js";
import { pose } from "./player.js";

it("keeps all 144 combinations across a save, including the last four shapes", () => {
  const values = new Set<string>();
  for (const [shape] of morbideNames.entries())
    for (const { hex: color } of morbideColors) {
      const raw = morbideValue(shape, color);
      expect(morbideLook(BotAvatarValueSchema.parse(raw), "agent")).toMatchObject({ shape, color });
      values.add(raw);
    }
  expect(values.size).toBe(144);
});

it("keeps automatic assignments on the original palette and lemon manual", () => {
  expect(BOT_COLOR_LIST).toHaveLength(11);
  const assigned = new Set<string>();
  for (let i = 0; i < 256; i++) {
    const id = `bot-${i}`;
    const color = morbideLook("", id).color;
    expect(color).toBe(resolvePersonaColorDef(id).hex);
    assigned.add(color);
  }
  expect(assigned).toEqual(new Set(BOT_COLOR_LIST.map((c) => c.hex)));
  expect(assigned.has(morbideColors[11]!.hex)).toBe(false);
});

it.each(["#123456", "#aB3", "#FFF", "#fff"])(
  "keeps a custom color %s across a shape change",
  (hex) => {
    const look = morbideLook(hex, "bot");
    expect(look.color).toBe(hex);
    const value = morbideValue(11, look.color);
    expect(morbideLook(value, "bot")).toMatchObject({ shape: 11, color: hex });
    expect(decodeURIComponent(morbideNotification({ id: "bot", color: value }))).toContain(
      `fill="${hex}"`,
    );
    if (hex.toUpperCase() === "#FFF") expect(look.edge).toBe(morbideLook("#FFFFFF", "bot").edge);
  },
);

it("maps shipped profiles and previous colors, with the same silhouette on a notification", () => {
  expect(Array.from({ length: 8 }, (_, i) => morbideLook(`#8B5CF6::shape_${i}`).shape)).toEqual([
    10, 4, 1, 2, 11, 3, 0, 6,
  ]);
  const legacy = morbideLook("#8B5CF6", "bot");
  expect(morbideLook("#8B5CF6::wear_book.rain.pilot", "bot")).toEqual(legacy);
  expect(morbideLook(`/api/v1/bot-avatars/space/bot/${"a".repeat(32)}`, "bot").shape).toBe(
    legacy.shape,
  );
  for (const value of ["#8B5CF6", "#8B5CF6::shape_2", "data:image/png;base64,abc", "", "broken"]) {
    const { shape, color } = morbideLook(value, "bot");
    if (value.startsWith("#")) expect(color).toBe("#A97EFE");
    expect(decodeURIComponent(morbideNotification({ id: "bot", color: value }))).toContain(
      morbideStill(shape, 64).body,
    );
  }
});

it("only celebrates completed work and plays sand in the selected direction", () => {
  expect(morbideState("idle", "writing")).toBe(5);
  expect(morbideState("idle", "error")).toBe(1);
  for (const [i] of morbideNames.entries()) {
    expect(pose(i, 0, 0).eyes).toBe("");
    expect(pose(i, 0, 0, 1).body).toBe(pose(1, 0, 43, 1).body);
    expect(pose(i, 0, 43, 1).eyes).not.toBe("");
    for (let state = 1; state <= 6; state++) {
      const { duration } = pose(i, state, 0);
      for (let tick = 0; tick < duration; tick++) {
        const frame = pose(i, state, tick);
        expect(frame.body).toMatch(/^M/);
        expect(frame.eyes).toMatch(/^M/);
      }
    }
  }
});
