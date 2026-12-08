import type { IncomingBotCall } from "@rakazo/contracts";
import { expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { startCall } from "./call-session";
import { respondToMobileCall } from "./incoming-calls";

vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-notifications", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../notifications/push", () => ({}));
vi.mock("../api/api-live", () => ({}));
vi.mock("../api/api", () => ({
  captureApiRequestContext: async () => ({ sessionGeneration: 1 }),
  rpc: vi.fn(),
}));
vi.mock("../api/session", () => ({
  currentSessionGeneration: () => 1,
  registerSessionDiskCache: vi.fn(),
}));
vi.mock("./call-session", () => ({
  getSnapshot: () => null,
  startCall: vi.fn(),
  subscribe: vi.fn(),
}));
vi.mock("./call-language-preference", () => ({
  setupWithCallAutoLanguage: async (load: (automatic: boolean) => Promise<unknown>) => ({
    autoLanguage: true,
    result: await load(true),
  }),
}));

it("passes the thread required by the voice provider when answering", async () => {
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "voice/status") return { transcribe: true, threadRequired: true };
    if (path === "threads/answerCall") return { opening: "Hello" };
    if (path === "threads/get") return { threadId: "thread-1" };
    throw new Error(path);
  }) as typeof rpc);
  const call: IncomingBotCall = {
    id: "bot-1",
    spaceId: "space-1",
    name: "Agent",
    color: "",
    incomingCall: {
      callId: "call-1",
      opening: "Hello",
      reason: "Review",
      expiresAt: new Date(Date.now() + 45_000).toISOString(),
    },
  };
  await respondToMobileCall(call, "answer");
  expect(startCall).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      botId: "bot-1",
      threadId: "thread-1",
      greeting: "Hello",
      answered: { callId: "call-1" },
    }),
  );
});
