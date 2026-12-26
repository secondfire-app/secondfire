import { afterEach, expect, it, vi } from "vitest";
import {
  dictationReleased,
  ordinaryMic,
  turnCapturePolicy,
} from "../calls/microphone-handoff-secondfire";
import { listen, setSpeechRecognizer, stop } from "./dictation";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

afterEach(() => {
  stop();
  setSpeechRecognizer(null);
  vi.useRealTimers();
});

it.each([true, false, undefined, "denied"] as const)(
  "requires native local support for the chosen locale (%s)",
  async (supported) => {
    const supports = vi.fn(() => supported === true || supported === "denied");
    const start = vi.fn();
    setSpeechRecognizer({
      start,
      stop: vi.fn(),
      abort: vi.fn(),
      getStateAsync: async () => "inactive",
      isRecognitionAvailable: () => true,
      requestPermissionsAsync: async () => ({ granted: supported !== "denied" }),
      getSupportedLocales: async () => ({ locales: [] }),
      getAudioSessionCategoryAndOptionsIOS: () => ({
        category: "playAndRecord",
        categoryOptions: [],
        mode: "default",
      }),
      addListener: () => ({ remove: () => undefined }),
      ...(supported === undefined ? {} : { supportsRequiredOnDeviceRecognition: supports }),
    });
    const onLocalUnavailable = vi.fn();
    const onGiveUp = vi.fn();
    await listen({
      lang: "it-IT",
      localOnly: true,
      onFinal: vi.fn(),
      onLocalUnavailable,
      onGiveUp,
    });
    if (supported === undefined) expect(supports).not.toHaveBeenCalled();
    else expect(supports).toHaveBeenCalledWith("it-IT");
    if (supported === "denied") {
      expect(start).not.toHaveBeenCalled();
      expect(onGiveUp).toHaveBeenCalledWith("permission");
      expect(onLocalUnavailable).not.toHaveBeenCalled();
    } else if (supported) {
      expect(start).toHaveBeenCalledWith(
        expect.objectContaining({ lang: "it-IT", requiresOnDeviceRecognition: true }),
      );
      expect(onLocalUnavailable).not.toHaveBeenCalled();
    } else {
      expect(start).not.toHaveBeenCalled();
      expect(onLocalUnavailable).toHaveBeenCalledOnce();
    }
  },
);

async function stoppingCall(state: string, throws = false) {
  vi.useFakeTimers();
  const ends = new Set<() => void>();
  const getStateAsync = vi.fn(async () => state);
  const abort = vi.fn(() => {
    if (throws) throw new Error("already stopped");
  });
  setSpeechRecognizer({
    start: vi.fn(),
    stop: vi.fn(),
    abort,
    getStateAsync,
    isRecognitionAvailable: () => true,
    requestPermissionsAsync: async () => ({ granted: true }),
    getSupportedLocales: async () => ({ locales: [] }),
    getAudioSessionCategoryAndOptionsIOS: () => ({
      category: "playAndRecord",
      categoryOptions: [],
      mode: "default",
    }),
    addListener(event, listener) {
      const notify = () => listener(null as never);
      if (event === "end") ends.add(notify);
      return { remove: () => ends.delete(notify) };
    },
  });
  await listen({ call: true, onFinal: vi.fn() });
  stop();
  await vi.advanceTimersByTimeAsync(0);
  return { ends, getStateAsync, abort };
}

it("releases an already inactive call recognizer without an end event", async () => {
  const fake = await stoppingCall("inactive");
  expect(fake.getStateAsync).toHaveBeenCalledOnce();
  expect(fake.ends.size).toBe(0);
  expect(ordinaryMic.busy).toBe(false);
});

it("cleans up after abort throws and checks the real state before reuse", async () => {
  const fake = await stoppingCall("recognizing", true);
  expect(fake.ends.size).toBe(0);
  expect(ordinaryMic.busy).toBe(false);
  expect(await dictationReleased()).toBe(false);
  fake.getStateAsync.mockResolvedValue("inactive");
  expect(await dictationReleased()).toBe(true);
});

it("checks again on timeout when native end never arrives", async () => {
  const fake = await stoppingCall("stopping");
  fake.getStateAsync.mockResolvedValue("inactive");
  await vi.advanceTimersByTimeAsync(1500);
  expect(fake.getStateAsync).toHaveBeenCalledTimes(2);
  expect(fake.ends.size).toBe(0);
  expect(ordinaryMic.busy).toBe(false);
  expect(await dictationReleased()).toBe(true);
});

it("skips a busy reading and retries on the next one without leaking listeners", async () => {
  const fake = await stoppingCall("recognizing");
  const first = dictationReleased();
  await vi.advanceTimersByTimeAsync(1500);
  expect(await first).toBe(false);
  expect(fake.ends.size).toBe(0);
  expect(ordinaryMic.busy).toBe(false);
  fake.getStateAsync.mockResolvedValue("inactive");
  expect(await dictationReleased()).toBe(true);
  const next = await stoppingCall("stopping");
  for (const end of next.ends) end();
  expect(await dictationReleased()).toBe(true);
  expect(next.ends.size).toBe(0);
});

it("does no handoff work when interruption is disabled", async () => {
  turnCapturePolicy.enabled = false;
  try {
    const fake = await stoppingCall("recognizing");
    expect(fake.abort).toHaveBeenCalledOnce();
    expect(fake.getStateAsync).not.toHaveBeenCalled();
    expect(fake.ends.size).toBe(0);
    expect(ordinaryMic.busy).toBe(false);
  } finally {
    turnCapturePolicy.enabled = true;
  }
});
