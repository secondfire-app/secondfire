import { i18n } from "@lingui/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopSpeechRecognition } from "./desktop-speech.js";
import { callInputAvailable, Dictation } from "./dictation.js";
import { onDeviceDictationStopped } from "./dictation-secondfire.js";
import { localTranscriptionModel } from "./tinyasr-preference.js";
import { TinyAsrSpeechRecognition } from "./tinyasr-speech.js";

beforeEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

afterEach(() => {
  localTranscriptionModel.set("system");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function stubHost(language: string) {
  vi.stubGlobal("navigator", {
    language,
    mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] })) },
  });
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("WebAssembly", { validate: () => true });
  vi.stubGlobal("Worker", class Worker {});
  vi.stubGlobal("DecompressionStream", class DecompressionStream {});
  let stored: string | null = null;
  vi.stubGlobal("localStorage", {
    getItem: () => stored,
    setItem: (_key: string, value: string) => {
      stored = value;
    },
    removeItem: () => {
      stored = null;
    },
  });
}

function stubRecorderFallback(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const track = { stop: vi.fn() };
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn(async () => ({ getTracks: () => [track] })),
    },
    language: "en-US",
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["audio"], { type: "audio/webm" }) });
        this.onstop?.();
      }
    },
  );
}

it.each([
  { restricted: true, code: "language-not-supported", reason: "language" },
  { restricted: true, code: "model-download", reason: "download" },
  { restricted: false },
  { restricted: undefined },
] as const)(
  "opens only an available local recognizer when required (%j)",
  async ({ restricted, code, reason }) => {
    const fetchMock = vi.fn();
    stubRecorderFallback(fetchMock);
    const start = vi.fn();
    class Recognition {
      static available = vi.fn(async () => (restricted ? "available" : "unavailable"));
      processLocally = false;
      onerror?: (event: { error: string }) => void;
      start() {
        start(this.processLocally);
        this.onerror?.({ error: code ?? "language-not-supported" });
      }
    }
    vi.stubGlobal("window", { SpeechRecognition: Recognition });
    const dictation = new Dictation();
    await dictation.listen({
      mode: "hold",
      transcribe: true,
      localOnly: async () => restricted !== false,
      onFinal: vi.fn(),
    });

    if (restricted === false) {
      expect(start).toHaveBeenCalledWith(false);
    } else {
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      if (restricted) expect(start).toHaveBeenCalledWith(true);
      else expect(start).not.toHaveBeenCalled();
      if (reason) expect(dictation.state.error).toBe(onDeviceDictationStopped(reason));
      else expect(dictation.state.error).toContain("solo sul dispositivo");
    }
    dictation.stop();
  },
);

it("starts the selected on-device engine for a private chat and a normal one", async () => {
  stubHost("en-US");
  vi.stubGlobal("window", {});
  localTranscriptionModel.set("tinyasr");
  const heard: string[] = [];
  const start = vi.spyOn(TinyAsrSpeechRecognition.prototype, "start").mockImplementation(function (
    this: TinyAsrSpeechRecognition,
  ) {
    heard.push(this.lang.toLowerCase());
  });
  const dictation = new Dictation();
  await dictation.listen({ mode: "hold", localOnly: async () => true, onFinal: vi.fn() });
  expect(start).toHaveBeenCalledOnce();
  expect(heard[0]).toContain("en");
  expect(fetch).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  expect(dictation.state.error).toBeUndefined();
  dictation.stop();

  await dictation.listen({ mode: "hold", localOnly: async () => false, onFinal: vi.fn() });
  expect(start).toHaveBeenCalledTimes(2);
  expect(heard[1]).toContain("en");
  expect(fetch).not.toHaveBeenCalled();
  expect(dictation.state.error).toBeUndefined();
  dictation.stop();
});

it("keeps a chosen on-device engine off the server when a call detects the language", async () => {
  stubHost("en-US");
  vi.stubGlobal("window", {});
  localTranscriptionModel.set("tinyasr");
  const recorderStart = vi.fn();
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "inactive";
      start = recorderStart;
      stop() {}
    },
  );
  const start = vi.spyOn(TinyAsrSpeechRecognition.prototype, "start").mockImplementation(() => {});
  const dictation = new Dictation();
  await dictation.listen({
    mode: "hold",
    transcribe: true,
    autoLanguage: true,
    onFinal: vi.fn(),
  });
  expect(start).toHaveBeenCalledOnce();
  expect(recorderStart).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  dictation.stop();
});

it("stops when the on-device language is missing instead of sending the recording", async () => {
  stubHost("eo");
  vi.stubGlobal("window", {});
  localTranscriptionModel.set("tinyasr");
  const dictation = new Dictation();
  await dictation.listen({ mode: "hold", transcribe: true, onFinal: vi.fn() });
  await vi.waitFor(() => expect(dictation.state.status).toBe("idle"));
  expect(dictation.state.error).toBe(onDeviceDictationStopped("language"));
  expect(fetch).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
});

it("stops when the on-device model fails to download instead of using stored consent", async () => {
  stubHost("en-US");
  vi.stubGlobal("window", {});
  localTranscriptionModel.set("tinyasr");
  vi.spyOn(TinyAsrSpeechRecognition.prototype, "start").mockImplementation(function (
    this: TinyAsrSpeechRecognition,
  ) {
    queueMicrotask(() => {
      this.onerror?.({ error: "model-download" });
      this.onend?.();
    });
  });
  const dictation = new Dictation();
  await dictation.listen({
    mode: "hold",
    transcribe: true,
    autoLanguage: true,
    onFinal: vi.fn(),
  });
  await vi.waitFor(() => expect(dictation.state.error).toBe(onDeviceDictationStopped("download")));
  expect(dictation.state.status).toBe("idle");
  expect(fetch).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
});

it("stops before the microphone when the chosen on-device engine cannot start", async () => {
  vi.stubGlobal("navigator", {
    language: "en-US",
    mediaDevices: { getUserMedia: vi.fn() },
  });
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => "tinyasr" });
  localTranscriptionModel.set("tinyasr");
  const dictation = new Dictation();
  await dictation.listen({
    mode: "hold",
    transcribe: true,
    autoLanguage: true,
    onFinal: vi.fn(),
  });
  expect(dictation.state.status).toBe("idle");
  expect(dictation.state.error).toBe(onDeviceDictationStopped("start"));
  expect(fetch).not.toHaveBeenCalled();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
});

it("keeps the selected engine binding even where another desktop engine is available", async () => {
  stubHost("eo");
  const started: boolean[] = [];
  vi.stubGlobal("window", {
    rakazoDesktop: {
      speech: {
        startOnDevice: vi.fn(async () => {
          started.push(true);
          return true;
        }),
        onEvent: () => () => undefined,
        stop: async () => undefined,
        abort: async () => undefined,
      },
    },
  });
  localTranscriptionModel.set("tinyasr");
  const tiny = vi.spyOn(TinyAsrSpeechRecognition.prototype, "start");
  const desktop = vi.spyOn(DesktopSpeechRecognition.prototype, "start");
  const dictation = new Dictation();
  await dictation.listen({ mode: "hold", localOnly: async () => true, onFinal: vi.fn() });
  expect(tiny).not.toHaveBeenCalled();
  expect(desktop).not.toHaveBeenCalled();
  expect(started).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(dictation.state.error).toBe(onDeviceDictationStopped("language"));
  dictation.stop();
});

it("refuses a private chat when no local engine is proven", async () => {
  stubHost("eo");
  vi.stubGlobal("window", {});
  localTranscriptionModel.set("tinyasr");
  const dictation = new Dictation();
  await dictation.listen({ mode: "hold", localOnly: async () => true, onFinal: vi.fn() });
  expect(dictation.state.error).toBe(onDeviceDictationStopped("language"));
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  dictation.stop();
});

it("stops before opening the microphone when it cannot read the preference", async () => {
  stubHost("en-US");
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("storage blocked");
    },
  });
  const dictation = new Dictation();
  await dictation.listen({ mode: "hold", transcribe: true, onFinal: vi.fn() });
  expect(dictation.state).toMatchObject({
    status: "idle",
    error: expect.stringMatching(/dictation setting|impostazione/i),
  });
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("lets an automatic-language call check its chosen offline input without provider transcription", () => {
  expect(callInputAvailable(false, true, true)).toBe(true);
  expect(callInputAvailable(false, true, false)).toBe(false);
});
