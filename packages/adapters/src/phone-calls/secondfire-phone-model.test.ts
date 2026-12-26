import { expect, it, vi } from "vitest";
import { PHONE_CALL_INPUT } from "./phone-call.test-support.js";
import { PhoneCallService } from "./phone-call-service.js";

it.each([
  ["openai", "gpt-live"],
  ["google", "removed"],
  ["elevenlabs", ""],
])("refuses %s %s before acquiring a line", async (provider, realtimeModel) => {
  const acquire = vi.fn();
  const calls = new PhoneCallService({
    prisma: {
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
  expect(result).toEqual({ error: expect.stringContaining("Voice settings") });
  expect(acquire).not.toHaveBeenCalled();
});
