import { afterEach, expect, it, vi } from "vitest";
import { chatLevelsOn } from "./secondfire-chat-levels-on";

afterEach(() => vi.unstubAllEnvs());

it("waits for the level in builds made with the older pilot flag, even when the chat has no level yet", () => {
  vi.stubEnv("EXPO_PUBLIC_SECONDFIRE_PILOT", "");
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  expect(chatLevelsOn({})).toBe(true);
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "");
  expect(chatLevelsOn({})).toBe(false);
  expect(chatLevelsOn({ voiceLocalOnly: false })).toBe(true);
});
