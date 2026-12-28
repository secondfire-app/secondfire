import {
  cloudWhite,
  contrastRatio,
  flameArt,
  flameLook,
  flames,
  flameValue,
  chatUserBubbleColors as originalBubble,
} from "@secondfire/core";
import { afterEach, expect, it, vi } from "vitest";
import { chatUserBubbleColors, resolvePersonaColorDef, senderTint } from "./bot-colors.js";

afterEach(() => vi.unstubAllEnvs());

it("keeps historical sender and bubble tints aligned with the portrait only in the preset", () => {
  const value = flameValue(9, "#8B5CF6");
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  const { color } = flameLook(value, "bot");
  expect(resolvePersonaColorDef("bot", value).hex).toBe(flameArt(value, "bot", 22).color);
  expect(chatUserBubbleColors(value, "bot")).toEqual(chatUserBubbleColors(color, "bot"));
  for (const { hex, fill } of flames) {
    expect(resolvePersonaColorDef("bot", hex).hex).toBe(fill);
    const bubble = chatUserBubbleColors(hex, "bot");
    if (hex === cloudWhite) {
      expect(bubble).toBeUndefined();
    } else {
      expect(bubble).toEqual(chatUserBubbleColors(fill, "bot"));
      expect(contrastRatio(bubble!.foreground, bubble!.background)).toBeGreaterThanOrEqual(4.5);
    }
  }
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "0");
  expect(resolvePersonaColorDef("bot", value).hex).toBe("#A97EFE");
  expect(chatUserBubbleColors(value, "bot")).toEqual(originalBubble(value, "bot"));
});

it("keeps all labels readable without changing the saved tint or a missing speaker", () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  for (const [muted, foreground] of [
    ["#232323", "#FFFFFF"],
    ["#F2F2F2", "#18191C"],
  ] as const) {
    const surface = { muted, foreground, mutedForeground: "#777777" };
    expect(senderTint(undefined, surface)).toBe(surface.mutedForeground);
    for (const hex of [...flames.map((entry) => entry.fill), "#fff", "#000"]) {
      expect(contrastRatio(senderTint(hex, surface), muted)).toBeGreaterThanOrEqual(4.5);
    }
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "0");
    expect(senderTint(muted, surface)).toBe(muted);
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  }
});
