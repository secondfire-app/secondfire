import type { VoiceStatus } from "@secondfire/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { withVoiceThreadRequirement } from "./voice-secondfire.js";

afterEach(() => vi.unstubAllEnvs());

const status = { ready: true, realtime: true } as unknown as VoiceStatus;

it.each([
  ["the pilot on", { KOALA_PILOT: "1" }, { threadRequired: true, liveChatRequired: true }],
  [
    "an installation that allows Live without a chat",
    { KOALA_PILOT: "1", KOALA_LIVE_WITHOUT_CHAT: "1" },
    { threadRequired: true },
  ],
  ["the pilot off", { KOALA_PILOT: "0" }, {}],
])("tells clients whether Live control needs a bot chat with %s", (_label, env, extra) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);

  expect(withVoiceThreadRequirement(status)).toEqual({ ...status, ...extra });
});
