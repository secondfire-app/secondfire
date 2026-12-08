// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import type { MobileBot } from "../api/mobile-types";
import { startCall } from "../calls/call-session";
import { useThreadVoiceCall } from "./thread-voice";

vi.mock("expo-router", () => ({ useRouter: () => ({}) }));
vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../api/api", () => ({
  rpc: vi.fn(),
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({ sessionGeneration: 1 }),
}));
vi.mock("../api/mobile-types", () => ({}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../calls/call-session", () => ({ startCall: vi.fn(() => "call-1") }));
vi.mock("../calls/call-language-preference", () => ({
  setupWithCallAutoLanguage: async (load: (autoLanguage: boolean) => Promise<unknown>) => ({
    autoLanguage: false,
    result: await load(false),
  }),
}));
vi.mock("../calls/call-sounds", () => ({ loadCallGreetingEnabled: async () => true }));
vi.mock("../calls/voice-chat-intent", () => ({
  onShortcutVoiceChat: () => () => undefined,
  takeShortcutVoiceChat: () => false,
}));
vi.mock("../voice/device-voice", () => ({ loadDeviceVoiceEnabled: async () => false }));
vi.mock("../voice/dictation", () => ({ available: async () => true }));
vi.mock("../voice/voice", () => ({}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([true, undefined])(
  "only waits for the thread if the server advertises the requirement (%s)",
  async (threadRequired) => {
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(rpc).mockImplementation((async (proc: string) => {
      if (proc === "voice/status") return { ready: true, transcribe: true, threadRequired };
      if (proc === "me") return { name: "Caller" };
      if (proc === "threads/get" && threadRequired) return { threadId: "active-thread" };
      throw new Error("Offline");
    }) as typeof rpc);
    const bots = [{ id: "bot-1", name: "Agent", threadId: "listed-thread" } as MobileBot];
    let startVoiceCall: (() => Promise<void>) | undefined;
    function Thread() {
      ({ startVoiceCall } = useThreadVoiceCall({
        botId: "bot-1",
        readOnly: false,
        mentionBots: bots,
        mentionBotsRef: { current: bots },
        shownThreadIdRef: { current: undefined },
        activeBotId: { current: "bot-1" },
      }));
      return null;
    }

    const root = createRoot(document.createElement("div"));
    try {
      act(() => root.render(<Thread />));
      await act(async () => startVoiceCall?.());
      expect(startCall).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ threadId: threadRequired ? "active-thread" : "listed-thread" }),
      );
      expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "threads/get")).toHaveLength(
        threadRequired ? 1 : 0,
      );
    } finally {
      act(() => root.unmount());
    }
  },
);
