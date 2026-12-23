// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { Alert } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import type { MobileBot } from "../api/mobile-types";
import { startCall } from "../calls/call-session";
import { useThreadVoiceCall } from "./thread-voice";

const local = vi.hoisted(() => ({
  dictationAvailable: true,
  voices: [{ identifier: "it-IT-local", name: "Alice", language: "it-IT" }],
  deviceVoice: false,
}));

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("../api/api", () => ({
  rpc: vi.fn(),
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({ sessionGeneration: 1 }),
}));
vi.mock("../api/mobile-types", () => ({}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "it",
  getActiveUiLocale: () => "it",
}));
vi.mock("../calls/call-session", () => ({
  getSnapshot: () => null,
  startCall: vi.fn(() => "call-1"),
}));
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
vi.mock("../voice/device-voice", () => ({
  needsDeviceVoiceConfirmation: async () => false,
  loadDeviceVoiceEnabled: async () => local.deviceVoice,
}));
vi.mock("../voice/dictation", () => ({
  available: async () => true,
  localRecognitionStatus: async () => (local.dictationAvailable ? "ready" : "unsupported"),
}));
vi.mock("../voice/bot-voices", () => ({
  deviceVoices: async () => local.voices,
}));
vi.mock("../voice/voice", () => ({}));

beforeEach(() => {
  local.dictationAvailable = true;
  local.voices = [{ identifier: "it-IT-local", name: "Alice", language: "it-IT" }];
  local.deviceVoice = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function triggerOutgoingCall(shownThreadId?: string) {
  const bots = [{ id: "bot-1", name: "Agent", threadId: "listed-thread" } as MobileBot];
  let startVoiceCall: (() => Promise<void>) | undefined;
  function Thread() {
    ({ startVoiceCall } = useThreadVoiceCall({
      botId: "bot-1",
      readOnly: false,
      mentionBots: bots,
      mentionBotsRef: { current: bots },
      shownThreadIdRef: { current: shownThreadId },
      activeBotId: { current: "bot-1" },
    }));
    return null;
  }

  const root = createRoot(document.createElement("div"));
  try {
    act(() => root.render(<Thread />));
    await act(async () => startVoiceCall?.());
  } finally {
    act(() => root.unmount());
  }
}

it.each([true, undefined])(
  "only waits for the thread if the server advertises the requirement (%s)",
  async (threadRequired) => {
    vi.mocked(rpc).mockImplementation((async (proc: string) => {
      if (proc === "voice/status") return { ready: true, transcribe: true, threadRequired };
      if (proc === "me") return { name: "Caller" };
      if (proc === "threads/get" && threadRequired) return { threadId: "active-thread" };
      throw new Error("Offline");
    }) as typeof rpc);

    await triggerOutgoingCall();
    expect(startCall).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ threadId: threadRequired ? "active-thread" : "listed-thread" }),
    );
    expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "threads/get")).toHaveLength(
      threadRequired ? 1 : 0,
    );
  },
);

it.each([
  { label: "without voice provider", providerReady: false },
  { label: "with voice provider connected", providerReady: true },
])(
  "starts a Restricted outgoing call strictly on-device when device voice is off ($label)",
  async ({ providerReady }) => {
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    vi.mocked(rpc).mockImplementation((async (proc: string) => {
      if (proc === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
      if (proc === "me") return { name: "Caller" };
      if (proc === "voice/status") return { ready: providerReady, transcribe: providerReady };
      throw new Error(proc);
    }) as typeof rpc);

    await triggerOutgoingCall("thread-1");

    expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "voice/status")).toHaveLength(0);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(startCall).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        botId: "bot-1",
        threadId: "thread-1",
        localOnly: true,
        transcribe: false,
        autoLanguage: false,
      }),
    );
  },
);

it("alerts clearly when local speech recognition is missing in a Restricted outgoing call", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  local.dictationAvailable = false;
  vi.mocked(rpc).mockImplementation((async (proc: string) => {
    if (proc === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
    throw new Error(proc);
  }) as typeof rpc);

  await triggerOutgoingCall("thread-1");

  expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "voice/status")).toHaveLength(0);
  expect(startCall).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith(
    "Could not start the call",
    expect.stringMatching(/solo sul dispositivo.*riconoscimento vocale locale/i),
  );
});

it("alerts clearly when local voices are missing in a Restricted outgoing call", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  local.voices = [];
  vi.mocked(rpc).mockImplementation((async (proc: string) => {
    if (proc === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
    throw new Error(proc);
  }) as typeof rpc);

  await triggerOutgoingCall("thread-1");

  expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "voice/status")).toHaveLength(0);
  expect(startCall).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith(
    "Could not start the call",
    expect.stringMatching(/voce disponibile sul dispositivo/i),
  );
});

it("keeps original provider setup alert for non-Restricted outgoing calls when device voice is off", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  vi.mocked(rpc).mockImplementation((async (proc: string) => {
    if (proc === "threads/get") return { threadId: "thread-1", voiceLocalOnly: false };
    if (proc === "voice/status") return { ready: false, transcribe: false };
    if (proc === "me") return { name: "Caller" };
    if (proc === "spaceSettings/overrides") return [];
    throw new Error(proc);
  }) as typeof rpc);

  await triggerOutgoingCall("thread-1");

  expect(vi.mocked(rpc).mock.calls.filter(([proc]) => proc === "voice/status")).toHaveLength(1);
  expect(startCall).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledWith(
    "Connect a voice provider",
    expect.any(String),
    expect.any(Array),
  );
});
