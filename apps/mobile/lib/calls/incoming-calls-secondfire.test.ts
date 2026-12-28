import type { IncomingBotCall } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { startCall } from "./call-session";
import { respondToMobileCall } from "./incoming-calls";

const local = vi.hoisted(() => ({
  dictationAvailable: true,
  voices: [{ identifier: "it-IT-local", name: "Alice", language: "it-IT" }],
  deviceVoice: false,
}));

vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-notifications", () => ({}));
vi.mock("react-native", () => ({ AppState: { currentState: "active" }, Platform: { OS: "ios" } }));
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
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "it",
  getActiveUiLocale: () => "it",
}));
vi.mock("../voice/device-voice", () => ({
  loadDeviceVoiceEnabled: async () => local.deviceVoice,
}));
vi.mock("../voice/dictation", () => ({
  localRecognitionStatus: async () => (local.dictationAvailable ? "ready" : "unsupported"),
}));
vi.mock("../voice/bot-voices", () => ({
  deviceVoices: async () => local.voices,
}));
vi.mock("./call-session", () => ({
  getSnapshot: () => null,
  startCall: vi.fn(),
  subscribe: vi.fn(),
}));
vi.mock("./call-language-preference", () => ({
  autoLanguageNeedsTranscription: () => "Automatic language needs transcription.",
  setupWithCallAutoLanguage: async (load: (automatic: boolean) => Promise<unknown>) => ({
    autoLanguage: false,
    result: await load(false),
  }),
}));

const sampleCall = (overrides: Partial<IncomingBotCall> = {}): IncomingBotCall => ({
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
  ...overrides,
});

beforeEach(() => {
  local.dictationAvailable = true;
  local.voices = [{ identifier: "it-IT-local", name: "Alice", language: "it-IT" }];
  local.deviceVoice = false;
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

it("passes the thread required by the voice provider when answering", async () => {
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "voice/status") return { ready: true, transcribe: true, threadRequired: true };
    if (path === "threads/answerCall") return { opening: "Hello" };
    if (path === "threads/get") return { threadId: "thread-1" };
    throw new Error(path);
  }) as typeof rpc);
  await respondToMobileCall(sampleCall(), "answer");
  expect(startCall).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      botId: "bot-1",
      threadId: "thread-1",
      greeting: "Hello",
      answered: expect.objectContaining({ callId: "call-1" }),
    }),
  );
});

it.each([
  { label: "without voice provider", providerReady: false },
  { label: "with voice provider connected", providerReady: true },
])(
  "answers a Restricted chat call strictly on-device when device voice is off ($label)",
  async ({ providerReady }) => {
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    vi.mocked(rpc).mockImplementation((async (path: string) => {
      if (path === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
      if (path === "threads/answerCall") return { opening: "Ciao" };
      if (path === "voice/status")
        return { ready: providerReady, transcribe: providerReady, realtime: providerReady };
      throw new Error(path);
    }) as typeof rpc);

    await respondToMobileCall(sampleCall({ threadId: "thread-1" }), "answer");

    expect(vi.mocked(rpc).mock.calls.filter(([path]) => path === "voice/status")).toHaveLength(0);
    expect(startCall).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        botId: "bot-1",
        threadId: "thread-1",
        localOnly: true,
        realtime: false,
        transcribe: false,
        autoLanguage: false,
        greeting: "Ciao",
      }),
    );
  },
);

it("reports missing local speech recognition for a Restricted incoming call without mentioning providers", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  local.dictationAvailable = false;
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
    throw new Error(path);
  }) as typeof rpc);

  await expect(respondToMobileCall(sampleCall(), "answer")).rejects.toThrow(
    /solo sul dispositivo.*riconoscimento vocale locale/i,
  );
  expect(vi.mocked(rpc).mock.calls.filter(([path]) => path === "voice/status")).toHaveLength(0);
  expect(vi.mocked(rpc).mock.calls.filter(([path]) => path === "threads/answerCall")).toHaveLength(
    0,
  );
  expect(startCall).not.toHaveBeenCalled();
});

it("reports missing local voices for a Restricted incoming call without mentioning providers", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  local.voices = [];
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "threads/get") return { threadId: "thread-1", voiceLocalOnly: true };
    throw new Error(path);
  }) as typeof rpc);

  await expect(respondToMobileCall(sampleCall(), "answer")).rejects.toThrow(
    /voce disponibile sul dispositivo/i,
  );
  expect(vi.mocked(rpc).mock.calls.filter(([path]) => path === "voice/status")).toHaveLength(0);
  expect(startCall).not.toHaveBeenCalled();
});

it("keeps original provider requirement for non-Restricted incoming calls when device voice is off", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "threads/get") return { threadId: "thread-1", voiceLocalOnly: false };
    if (path === "voice/status") return { ready: false, transcribe: false };
    throw new Error(path);
  }) as typeof rpc);

  await expect(respondToMobileCall(sampleCall(), "answer")).rejects.toThrow(
    /Add a voice provider in Voice settings/i,
  );
  expect(vi.mocked(rpc).mock.calls.filter(([path]) => path === "voice/status")).toHaveLength(1);
});
