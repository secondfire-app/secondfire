import {
  CALL_CUE_AFTER_MS,
  CALL_ECHO_GUARD_MS,
  heardReplyOf,
  INTERIM_BARGE_IN_MS,
} from "@secondfire/core";
import { flush } from "@secondfire/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { setSpeechRecognizer, stop } from "../voice/dictation";
import { queueSpeech, stopSpeaking } from "../voice/voice";
import { recordClip, transcribeClip } from "../voice/voice-clip";
import type { CallDeps, DictationHandlers } from "./call-deps";
import { productionDeps } from "./call-deps";
import {
  endCall,
  getSnapshot,
  setCallProviderTranscribe,
  startCall,
  toggleMute,
} from "./call-session";

import { ordinaryMic } from "./microphone-handoff-secondfire";

const native = vi.hoisted(() => vi.fn());
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: native }));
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
  startWaitSound: vi.fn(async () => undefined),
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
    getStateAsync: async () => "inactive",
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
    getStateAsync: async () => "inactive",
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

const replyLine = "La prima tappa del viaggio è ancora da decidere. No, aspetta un momento.";
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function callWithPlayback(options: { old?: boolean; refused?: boolean; cue?: boolean } = {}) {
  vi.useFakeTimers();
  let receive: (event: object) => void = () => undefined;
  let id = "";
  const audio = {
    startTurnCapture: vi.fn((token: string) => {
      id = token;
    }),
    recognizeTurn: vi.fn(),
    stopTurnCapture: vi.fn(),
    addListener: vi.fn((_name: string, handler: typeof receive) => {
      receive = handler;
      return { remove: vi.fn() };
    }),
  };
  native.mockReturnValue(options.old ? { addListener: audio.addListener } : audio);
  const sends: { text: string; clientNonce: string }[] = [];
  vi.mocked(rpc).mockImplementation((async (
    path: string,
    input: { text: string; clientNonce: string },
  ) => {
    if (path === "aiConsent/status")
      return { recipients: [{ use: "voice", allowed: !options.refused }] };
    if (path === "threads/send") {
      sends.push(input);
      return { threadId: "thread", runId: "run" };
    }
    return {};
  }) as typeof rpc);
  let resolve: (() => void) | undefined;
  vi.mocked(stopSpeaking).mockImplementation(() => resolve?.());
  vi.mocked(queueSpeech).mockImplementation(async (_text, speech) => {
    speech?.onPlaybackStart?.();
    await new Promise<void>((done) => {
      resolve = done;
    });
    return true;
  });
  let thread!: Parameters<CallDeps["watch"]>[3];
  let reply!: Parameters<CallDeps["watch"]>[1];
  let dictate!: DictationHandlers;
  const listen = vi.fn(async (handlers: DictationHandlers) => {
    dictate = handlers;
    return true;
  });
  startCall(
    {
      botId: "bot",
      botName: "Agent",
      threadId: "thread",
      deviceOnly: true,
      requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
    },
    {
      watch(botId, say, _end, update) {
        reply = say;
        thread = update;
        update({
          botId,
          threadId: "thread",
          messages: [],
          run: null,
          cursor: 0,
          olderCursor: null,
        });
        return () => undefined;
      },
      dictate: listen,
      localOnly: async () => false,
    },
  );
  await tick();
  dictate.onFinal("Come va il viaggio?");
  await tick();
  if (options.cue) await tick(CALL_CUE_AFTER_MS);
  else reply("first", replyLine, "run");
  await vi.dynamicImportSettled();
  await tick();
  const event = (kind: string, extra = {}) => receive({ id, kind, ...extra });
  const ready = (route = "headphones", echoCancelled = true) =>
    event("ready", { route, echoCancelled });
  const words = (text: string, final = true) => event("words", { text, final });
  return {
    audio,
    event,
    ready,
    words,
    reply,
    sends,
    listen,
    ask: () => dictate.onFinal("Verifica ancora"),
    fail: () =>
      thread({
        botId: "bot",
        threadId: "thread",
        messages: [],
        cursor: 1,
        olderCursor: null,
        run: { id: "run", status: "failed", error: "failure" },
      }),
    end: () => resolve?.(),
  };
}

it("cuts two saved answers at their audible starts and sends only the new words and cut positions", async () => {
  const call = await callWithPlayback();
  for (const [index, text] of ["Cambia la data", "Partiamo invece domani"].entries()) {
    if (index) {
      call.reply("second", replyLine, "run");
      await tick();
    }
    call.ready(index ? "speaker" : "headphones");
    await tick(1000 - INTERIM_BARGE_IN_MS);
    call.event("speech");
    call.words(text, false);
    await tick(INTERIM_BARGE_IN_MS);
    expect(getSnapshot()?.phase).toBe("listening");
    expect(getSnapshot()?.exchanges.at(-1)?.text).toBe("La prima…");
    call.words(text);
    await tick();
    const sent = call.sends.at(-1);
    expect(sent?.text).toBe(text);
    expect(heardReplyOf(sent?.clientNonce)).toEqual({
      messageId: index ? "second" : "first",
      chars: 13,
    });
    expect(sent?.clientNonce).not.toContain("prima");
  }
  expect(call.audio.stopTurnCapture).toHaveBeenCalledTimes(2);
  expect(call.sends).toHaveLength(3);
});

it("keeps noise out of transcription and ignores the voice reading back the reply", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.words("Rumore breve");
  expect(call.audio.recognizeTurn).not.toHaveBeenCalled();
  call.event("speech");
  expect(call.audio.recognizeTurn).toHaveBeenCalledOnce();
  call.words("La prima", false);
  call.words(replyLine);
  expect(getSnapshot()?.phase).toBe("speaking");
  expect(call.sends).toHaveLength(1);
});

it("cuts the spoken wait without inventing a saved reply", async () => {
  const call = await callWithPlayback({ cue: true });
  call.ready();
  call.event("speech");
  call.words("Preferisco lunedì");
  await tick();
  expect(call.sends.at(-1)?.text).toBe("Preferisco lunedì");
  expect(heardReplyOf(call.sends.at(-1)?.clientNonce)).toBeUndefined();
  expect(getSnapshot()?.exchanges.map((line) => line.role)).toEqual(["user", "user"]);
});

it.each(["mute", "hangup", "lost"])(
  "drops a late final after %s halfway through a cut",
  async (reason) => {
    const call = await callWithPlayback();
    call.ready();
    call.event("speech");
    call.words("Un altro giorno", false);
    await tick(INTERIM_BARGE_IN_MS);
    if (reason === "mute") toggleMute();
    if (reason === "hangup") endCall();
    if (reason === "lost") call.event("lost");
    call.words("Un altro giorno");
    await tick(3000);
    expect(call.audio.stopTurnCapture).toHaveBeenCalledOnce();
    expect(call.sends).toHaveLength(1);
    expect(call.listen).toHaveBeenCalledOnce();
  },
);

it("returns to ordinary listening when the local recognizer retracts a cut", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("Un altro giorno", false);
  await tick(INTERIM_BARGE_IN_MS);
  call.words("");
  await tick();
  expect(call.audio.stopTurnCapture).toHaveBeenCalledOnce();
  expect(call.listen).toHaveBeenCalledTimes(2);
  expect(call.sends).toHaveLength(1);
});

it.each([
  ["bluetooth", true],
  ["speaker", false],
] as const)("closes on an unsafe route %s with cancellation %s", async (route, aec) => {
  const call = await callWithPlayback();
  call.ready(route, aec);
  call.event("speech");
  expect(call.audio.stopTurnCapture).toHaveBeenCalledOnce();
  expect(call.audio.recognizeTurn).not.toHaveBeenCalled();
});

it.each([{ old: true }, { refused: true }])(
  "preserves the full echo guard with %j",
  async (options) => {
    const call = await callWithPlayback(options);
    expect(native).toHaveBeenCalled();
    if (options.refused)
      expect(rpc).toHaveBeenCalledWith("aiConsent/status", expect.anything(), expect.anything());
    expect(call.audio.startTurnCapture).not.toHaveBeenCalled();
    expect(call.audio.addListener).not.toHaveBeenCalled();
    call.end();
    await tick(CALL_ECHO_GUARD_MS - 1);
    expect(call.listen).toHaveBeenCalledOnce();
    await tick(1);
    expect(call.listen).toHaveBeenCalledTimes(2);
  },
);

it.each(["", replyLine, "partial", "silence"])(
  "listens again after a false alarm (%s)",
  async (noise) => {
    const call = await callWithPlayback();
    call.ready();
    call.event("speech");
    if (noise !== "silence")
      call.words(noise === "partial" ? "La prima" : noise, noise !== "partial");
    await tick(1300);
    expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(2);
    call.ready();
    call.event("speech");
    call.words("Partiamo domani");
    await tick();
    expect(call.sends.map((s) => s.text)).toEqual(["Come va il viaggio?", "Partiamo domani"]);
  },
);

it("limits repeated false alarms to two restarts per playback", async () => {
  const call = await callWithPlayback();
  for (let n = 0; n < 6; n++) {
    call.ready();
    call.event("speech");
    call.words("");
    await tick();
  }
  expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(3);
  expect(call.audio.stopTurnCapture).toHaveBeenCalledTimes(3);
});

it.each(["No", "Aspetta"])(
  "waits for a standalone stop also present in the answer (%s)",
  async (word) => {
    const call = await callWithPlayback();
    call.ready();
    call.event("speech");
    call.words(word);
    await tick(INTERIM_BARGE_IN_MS - 1);
    expect(getSnapshot()?.phase).toBe("speaking");
    await tick(1);
    expect(call.sends.at(-1)?.text).toBe(word);
  },
);

it("rejects a stop that develops into echo and rearms", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("No", false);
  await tick(100);
  call.words("No, aspetta un momento");
  await tick(1300);
  expect(call.sends).toHaveLength(1);
  expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(2);
});

it("keeps ordinary dictation closed while a provider probe lands during a cut", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("Partiamo domani", false);
  await tick(INTERIM_BARGE_IN_MS);
  setCallProviderTranscribe(true);
  await tick(700);
  call.words("Partiamo domani mattina", false);
  await tick(900);
  expect(getSnapshot()?.muted).toBe(false);
  expect(call.listen).toHaveBeenCalledOnce();
  call.words("Partiamo domani mattina");
  await tick();
  expect(call.sends.at(-1)?.text).toBe("Partiamo domani mattina");
});

it.each([false, true])(
  "waits for native stop before reopening, failing closed on timeout (%s)",
  async (timeout) => {
    const call = await callWithPlayback();
    let release!: () => void;
    call.audio.stopTurnCapture.mockReturnValue(
      new Promise<void>((done) => {
        release = done;
      }),
    );
    call.ready();
    call.event("speech");
    call.words("Partiamo domani", false);
    await tick(INTERIM_BARGE_IN_MS);
    call.words("");
    await tick(100);
    expect(call.listen).toHaveBeenCalledOnce();
    if (timeout) {
      await tick(2000);
      expect(getSnapshot()?.muted).toBe(true);
    }
    release();
    await tick();
    expect(call.listen).toHaveBeenCalledTimes(timeout ? 1 : 2);
  },
);

it("does not give a failed turn the previous answer identifier", async () => {
  const call = await callWithPlayback();
  call.end();
  await tick(CALL_ECHO_GUARD_MS);
  call.ask();
  await tick();
  call.fail();
  await tick();
  expect(getSnapshot()?.phase).toBe("speaking");
  expect(call.audio.startTurnCapture).toHaveBeenCalledOnce();
});

it("waits for ordinary capture to release the microphone before starting the detector", async () => {
  const release = ordinaryMic.hold();
  try {
    const call = await callWithPlayback();
    expect(call.audio.startTurnCapture).not.toHaveBeenCalled();
    release();
    await tick();
    expect(call.audio.startTurnCapture).toHaveBeenCalledOnce();
  } finally {
    release();
  }
});

it("does not restart a false alarm until native stop finishes or after hang-up", async () => {
  const call = await callWithPlayback();
  let release!: () => void;
  call.audio.stopTurnCapture.mockReturnValue(
    new Promise<void>((done) => {
      release = done;
    }),
  );
  call.ready();
  call.event("speech");
  call.words("");
  await tick(500);
  expect(call.audio.startTurnCapture).toHaveBeenCalledOnce();
  release();
  await tick();
  expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(2);
  call.audio.stopTurnCapture.mockReturnValue(
    new Promise<void>((done) => {
      release = done;
    }),
  );
  call.ready();
  call.event("speech");
  call.words("");
  endCall();
  release();
  await tick();
  expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(2);
});

it("does not accumulate a running echo before the next question", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("La prima", false);
  await tick();
  expect(call.audio.startTurnCapture).toHaveBeenCalledTimes(2);
  call.ready();
  call.event("speech");
  call.words("Vorrei cambiare giorno");
  await tick();
  expect(call.sends.at(-1)?.text).toBe("Vorrei cambiare giorno");
});

it("silences the reply after a partial stop but keeps the next words after a 350 ms pause", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("Aspetta", false);
  await tick(300);
  expect(getSnapshot()?.phase).toBe("listening");
  await tick(50);
  expect(call.audio.stopTurnCapture).not.toHaveBeenCalled();
  expect(call.sends).toHaveLength(1);
  call.words("Aspetta cambiamo giorno");
  await tick();
  expect(call.sends.map((s) => s.text)).toEqual(["Come va il viaggio?", "Aspetta cambiamo giorno"]);
});

it("waits the full silence interval to submit an unfinished standalone stop", async () => {
  const call = await callWithPlayback();
  call.ready();
  call.event("speech");
  call.words("No", false);
  await tick(1199);
  expect(call.sends).toHaveLength(1);
  await tick(1);
  expect(call.sends.at(-1)?.text).toBe("No");
});
