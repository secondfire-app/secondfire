import { expect, it, vi } from "vitest";
import { preparePlaceCall } from "../runs/tools/run-tools-phone-calls.js";
import { PHONE_CALL_INPUT } from "./phone-call.test-support.js";
import { PhoneCallService } from "./phone-call-service.js";

it.each([
  ["openai", "gpt-live"],
  ["google", "removed"],
  ["google", "gemini-live-duplex-1"],
  ["openai", "gpt-live-chatgpt"],
  ["openai-codex", ""],
  ["elevenlabs", ""],
])("refuses %s %s before acquiring a line", async (provider, realtimeModel) => {
  const acquire = vi.fn();
  const calls = new PhoneCallService({
    prisma: {
      user: { findUnique: async () => ({ locale: "en" }) },
      phoneCall: { findUnique: async () => null, count: acquire },
      spaceSettingOverride: { findUnique: async () => null },
      userVoicePreference: { findFirst: async () => ({ credential: { provider }, realtimeModel }) },
    },
  } as never);
  const result = await calls.place(
    { userId: "owner", spaceId: "space", id: "run", threadId: "thread", botId: "bot" },
    PHONE_CALL_INPUT,
    "test",
    {},
  );
  expect(result).toEqual({
    error: expect.stringContaining(
      provider === "elevenlabs" || provider === "openai-codex" ? "another provider" : "Call model",
    ),
  });
  expect(acquire).not.toHaveBeenCalled();
});

it.each([
  ["it-IT", "gemini-live-duplex-1", "Modello per le chiamate"],
  ["en", "gemini-live-duplex-1", "Call model"],
  ["it", "", "Collega"],
  ["en", "", "Connect"],
])("refuses before approval in %s for %s", async (locale, realtimeModel, message) => {
  const needsLine = vi.fn();
  const prisma = {
    user: { findUnique: async () => ({ locale }) },
    spaceSettingOverride: { findUnique: async () => null },
    userVoicePreference: {
      findFirst: async () =>
        realtimeModel ? { credential: { provider: "google" }, realtimeModel } : null,
    },
  };
  const result = await preparePlaceCall(
    {
      deps: { prisma, phoneCalls: { needsLine, limits: { maxCallMinutes: 10 } } },
      run: { userId: "owner", spaceId: "space" },
    } as never,
    PHONE_CALL_INPUT,
  );
  expect(result).toEqual({ error: expect.stringContaining(message) });
  expect(needsLine).not.toHaveBeenCalled();
});
