import { CALL_ECHO_GUARD_MS } from "@rakazo/core";
import { flush } from "@rakazo/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { setSpeechRecognizer, stop } from "../voice/dictation";
import { queueSpeech } from "../voice/voice";
import { recordClip, transcribeClip } from "../voice/voice-clip";
import { productionDeps } from "./call-deps";
import { endCall, getSnapshot, startCall, toggleMute } from "./call-session";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../native/haptics", () => ({ hapticImpact: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("../platform/monitoring", () => ({ reportMobileError: vi.fn() }));
vi.mock("../api/api", () => ({ rpc: vi.fn() }));
vi.mock("../api/api-server", () => ({ configureSessionEndHangUp: vi.fn() }));
vi.mock("../api/api-live", () => ({
  subscribeThread: async (
    _target: unknown,
    _cursor: number,
    _event: unknown,
    signal: AbortSignal,
  ) =>
    new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    ),
}));
vi.mock("../api/session", () => ({
  currentSessionGeneration: () => 1,
  subscribeSessionGeneration: vi.fn(),
}));
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "it",
  getActiveUiLocale: () => "it",
}));
vi.mock("../voice/voice", () => ({
  createSpeechOwner: () => Symbol(),
  setCallAudio: async () => undefined,
  ensureVoiceConsent: async () => undefined,
  queueSpeech: vi.fn(async () => false),
  stopSpeaking: vi.fn(),
}));
vi.mock("../voice/voice-clip", () => ({
  ExpectedTurnFailure: Error,
  recordClip: vi.fn(async () => null),
  transcribeClip: vi.fn(),
}));
vi.mock("./call-sounds", () => ({
  playCallCue: async () => undefined,
  preloadWaitSound: async () => undefined,
  releaseWaitSound: vi.fn(),
  stopWaitSound: vi.fn(),
}));

afterEach(() => {
  endCall();
  stop();
  setSpeechRecognizer(null);
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it.each([
  { restricted: true, supported: false },
  { restricted: undefined, supported: false },
  { restricted: undefined, supported: false, incoming: true },
  { restricted: false, supported: false, reclassified: true },
  { restricted: true, supported: true },
  { restricted: true, supported: true, automatic: true },
  { restricted: true, supported: true, denied: true },
])("opens only the local call recognizer when required (%j)", async (test) => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  if (test.incoming) vi.useFakeTimers();
  let voiceLocalOnly = test.restricted;
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "threads/get") {
      return { threadId: "thread", voiceLocalOnly, messages: [], cursor: 0 };
    }
    return {};
  }) as typeof rpc);
  const start = vi.fn();
  setSpeechRecognizer({
    start,
    stop: vi.fn(),
    abort: vi.fn(),
    supportsRequiredOnDeviceRecognition: () => test.supported,
    isRecognitionAvailable: () => true,
    requestPermissionsAsync: async () => ({ granted: !test.denied }),
    getSupportedLocales: async () => ({ locales: [] }),
    getAudioSessionCategoryAndOptionsIOS: () => ({
      category: "playAndRecord",
      categoryOptions: [],
      mode: "default",
    }),
    addListener: () => ({ remove: () => undefined }),
  });
  startCall({
    botId: "bot",
    botName: "Agent",
    threadId: "thread",
    transcribe: true,
    autoLanguage: test.automatic,
    greeting: test.incoming ? "Hello" : undefined,
    answered: test.incoming ? { callId: "incoming" } : undefined,
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
  });
  if (test.incoming) await vi.advanceTimersByTimeAsync(CALL_ECHO_GUARD_MS);
  else await flush();

  if (test.reclassified) {
    expect(start).toHaveBeenCalledWith(
      expect.not.objectContaining({ requiresOnDeviceRecognition: true }),
    );
    start.mockClear();
    voiceLocalOnly = true;
    toggleMute();
    toggleMute();
    await flush();
  }

  expect(recordClip).not.toHaveBeenCalled();
  expect(transcribeClip).not.toHaveBeenCalled();
  if (test.supported && !test.denied) {
    expect(start).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requiresOnDeviceRecognition: true }),
    );
  } else {
    expect(start).not.toHaveBeenCalled();
    expect(getSnapshot()?.caption).toContain(
      test.denied ? "Consenti l’accesso" : "solo sul dispositivo",
    );
    expect(getSnapshot()?.muted).toBe(true);
  }
});

it("keeps call read-aloud on-device when started in localOnly mode", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  vi.mocked(queueSpeech).mockResolvedValueOnce(true);
  vi.mocked(rpc).mockImplementation((async (path: string) => {
    if (path === "threads/get") {
      return { threadId: "thread", voiceLocalOnly: true, messages: [], cursor: 0 };
    }
    return {};
  }) as typeof rpc);

  startCall({
    botId: "bot",
    botName: "Agent",
    threadId: "thread",
    transcribe: false,
    localOnly: true,
    greeting: "Ciao",
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
  });
  await flush();

  expect(queueSpeech).toHaveBeenCalledWith(
    "Ciao",
    expect.objectContaining({ botId: "bot", threadId: "thread", localOnly: true }),
  );
});

it("keeps mic on-device without querying threads/get on each turn when started with localOnly", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  vi.mocked(rpc).mockResolvedValue({
    threadId: "thread",
    voiceLocalOnly: true,
    messages: [],
    cursor: 0,
  });
  const start = vi.fn();
  setSpeechRecognizer({
    start,
    stop: vi.fn(),
    abort: vi.fn(),
    supportsRequiredOnDeviceRecognition: () => true,
    isRecognitionAvailable: () => true,
    requestPermissionsAsync: async () => ({ granted: true }),
    getSupportedLocales: async () => ({ locales: [] }),
    getAudioSessionCategoryAndOptionsIOS: () => ({
      category: "playAndRecord",
      categoryOptions: [],
      mode: "default",
    }),
    addListener: () => ({ remove: () => undefined }),
  });

  startCall({
    botId: "bot",
    botName: "Agent",
    threadId: "thread",
    transcribe: false,
    localOnly: true,
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
  });
  await flush();
  vi.mocked(rpc).mockClear();
  toggleMute();
  toggleMute();
  await flush();

  expect(start).toHaveBeenCalledTimes(2);
  expect(start).toHaveBeenLastCalledWith(
    expect.objectContaining({ requiresOnDeviceRecognition: true }),
  );
  expect(rpc).not.toHaveBeenCalledWith("threads/get", expect.anything(), expect.anything());
});

it("switches both mic and read-aloud to on-device when thread becomes Restricted mid-call", async () => {
  vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
  vi.mocked(queueSpeech).mockResolvedValue(true);
  vi.mocked(rpc).mockResolvedValue({
    threadId: "thread",
    voiceLocalOnly: true,
    messages: [],
    cursor: 1,
  });

  const deps = productionDeps({
    callId: "call-1",
    generation: 1,
    threadId: "thread",
    localOnly: false,
    autoLanguage: () => false,
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
    onUnauthorized: vi.fn(),
    onFeedLost: vi.fn(),
  });
  const stopWatch = deps.watch("bot", vi.fn(), vi.fn(), vi.fn());
  await flush();
  vi.mocked(rpc).mockClear();

  expect(await deps.localOnly?.("bot", new AbortController().signal)).toBe(true);
  expect(rpc).not.toHaveBeenCalledWith("threads/get", expect.anything(), expect.anything());

  await deps.speak("bot", "Risposta riservata", false);
  expect(queueSpeech).toHaveBeenCalledWith(
    "Risposta riservata",
    expect.objectContaining({ botId: "bot", threadId: "thread", localOnly: true }),
  );
  stopWatch();
});
