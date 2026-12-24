import { CALL_CUE_AFTER_MS } from "@rakazo/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { queueSpeech, stopSpeaking } from "../voice/voice";
import { transcribeClip } from "../voice/voice-clip";
import { productionDeps } from "./call-deps";
import { startWaitSound, stopWaitSound } from "./call-sounds";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../api/api", () => ({ rpc: vi.fn() }));
vi.mock("../api/api-live", () => ({ subscribeThread: vi.fn() }));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "it-IT",
  getActiveUiLocale: () => "it",
}));
vi.mock("../voice/voice", () => ({
  createSpeechOwner: () => Symbol(),
  ensureVoiceConsent: async () => undefined,
  queueSpeech: vi.fn(),
  setCallAudio: vi.fn(),
  stopSpeaking: vi.fn(),
}));
vi.mock("../voice/voice-secondfire", () => ({ usesMobileDeviceVoice: async () => false }));
vi.mock("../voice/voice-clip", () => ({
  microphonePermission: vi.fn(),
  recordClip: async () => null,
  SILENCE_HANG_MS: 1_200,
  transcribeClip: vi.fn(),
}));
vi.mock("./call-sounds", () => ({
  loadCallSoundsEnabled: vi.fn(),
  playCallCue: vi.fn(),
  preloadWaitSound: async () => undefined,
  releaseWaitSound: vi.fn(),
  startWaitSound: vi.fn(async () => undefined),
  stopWaitSound: vi.fn(),
}));

const LINE = "Un attimo, guardo.";
const PREPARE_MS = 300;
const SAY_MS = 1_000;
let recipients: { use: "voice"; allowed: boolean; optional?: boolean; declined?: boolean }[];

beforeEach(() => {
  vi.useFakeTimers();
  recipients = [{ use: "voice", allowed: true }];
  vi.mocked(rpc).mockImplementation((async (path: string) =>
    path === "aiConsent/status" ? { recipients } : { runId: "run-1" }) as typeof rpc);
  vi.mocked(queueSpeech).mockImplementation(async (_text, options) => {
    await new Promise((resolve) => setTimeout(resolve, PREPARE_MS));
    options?.onPlaybackStart?.();
    await new Promise((resolve) => setTimeout(resolve, SAY_MS));
    return true;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const call = () =>
  productionDeps({
    callId: "call-1",
    generation: 1,
    threadId: "thread",
    autoLanguage: () => false,
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 1 },
    onUnauthorized: vi.fn(),
    onFeedLost: vi.fn(),
  });
const said = () => vi.mocked(queueSpeech).mock.calls.map(([text]) => text);
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("says the wait line aloud, once, in the caller's language, with the wait sound paused", async () => {
  const deps = call();
  await deps.send("bot", "What is on Friday?", "nonce");
  deps.waitSound("start");
  await tick(CALL_CUE_AFTER_MS - 1);
  expect(said()).toEqual([]);
  await tick(1 + PREPARE_MS);
  expect(said()).toEqual([LINE]);
  expect(stopWaitSound).toHaveBeenCalledOnce();
  expect(startWaitSound).toHaveBeenCalledOnce();
  await tick(SAY_MS);
  expect(startWaitSound).toHaveBeenCalledTimes(2);
  await tick(60_000);
  expect(said()).toEqual([LINE]);
});

it("stays quiet when the reply comes first, and lets a line already heard end before the reply", async () => {
  const quick = call();
  await quick.send("bot", "Hello", "nonce");
  await tick(CALL_CUE_AFTER_MS - 1);
  void quick.speak("bot", "Hi there.", true);
  await tick(60_000);
  expect(said()).toEqual(["Hi there."]);

  vi.mocked(queueSpeech).mockClear();
  vi.mocked(stopSpeaking).mockClear();
  const slow = call();
  await slow.send("bot", "What is on Friday?", "nonce");
  await tick(CALL_CUE_AFTER_MS + PREPARE_MS);
  // Joins the line being heard instead of cutting it off, although this reply came whole.
  void slow.speak("bot", "Friday is free.");
  expect(said()).toEqual([LINE, "Friday is free."]);
  expect(stopSpeaking).not.toHaveBeenCalled();
});

it.each<[string, (deps: ReturnType<typeof call>) => unknown]>([
  ["the caller hangs up", (deps) => deps.stopSpeaking()],
  ["the microphone opens again", (deps) => deps.record(new AbortController().signal)],
  ["the bot stops working", (deps) => deps.waitSound("stop")],
])("says nothing once %s", async (_case, end) => {
  const deps = call();
  await deps.send("bot", "What is on Friday?", "nonce");
  await Promise.resolve(end(deps)).catch(() => undefined);
  await tick(60_000);
  expect(said()).toEqual([]);
});

it("cuts the line off on hang-up", async () => {
  const deps = call();
  await deps.send("bot", "What is on Friday?", "nonce");
  await tick(CALL_CUE_AFTER_MS + PREPARE_MS);
  deps.stopSpeaking();
  expect(stopSpeaking).toHaveBeenCalled();
});

it("never brings up a question about voice data just to say one moment", async () => {
  recipients = [{ use: "voice", allowed: false }];
  const deps = call();
  await deps.send("bot", "What is on Friday?", "nonce");
  await tick(60_000);
  expect(said()).toEqual([]);
});

it("sends each turn with a random key and reports its times under the same key", async () => {
  const signal = new AbortController().signal;
  vi.mocked(transcribeClip).mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    return "What is on Friday?";
  });
  const deps = call();
  await deps.record(signal);
  const heard = deps.transcribe({} as never, signal);
  await tick(700);
  await deps.send("bot", await heard, "nonce");
  const keySent = (path: string) =>
    vi
      .mocked(rpc)
      .mock.calls.flatMap(([sent, input]) =>
        sent === path ? [(input as { callTurn: { key: string } }).callTurn.key] : [],
      )[0];
  const key = keySent("threads/send");
  expect(key).toEqual(expect.any(String));
  await tick(CALL_CUE_AFTER_MS + PREPARE_MS + SAY_MS);
  void deps.speak("bot", "Friday is free.");
  await tick(PREPARE_MS);
  const reported = vi.mocked(rpc).mock.calls.find(([path]) => path === "analytics/voiceTiming");
  expect(reported?.[1]).toEqual({
    mode: "regular",
    outcome: "playing",
    surface: "ios",
    turnKey: key,
    // The recorder stops 1.2 s after the last word.
    heardMs: 1_900,
    transcribeMs: 700,
    cueStartMs: CALL_CUE_AFTER_MS + PREPARE_MS,
    replyReadyMs: CALL_CUE_AFTER_MS + PREPARE_MS + SAY_MS,
    playbackStartMs: CALL_CUE_AFTER_MS + 2 * PREPARE_MS + SAY_MS,
    elapsedMs: CALL_CUE_AFTER_MS + 2 * PREPARE_MS + SAY_MS,
  });

  await deps.followUp("bot", "And Monday?", "nonce-2");
  expect(keySent("threads/followUp")).toEqual(expect.any(String));
  expect(keySent("threads/followUp")).not.toBe(key);
});
