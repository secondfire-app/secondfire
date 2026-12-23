import { afterEach, expect, it, vi } from "vitest";
import { Dictation } from "./dictation.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function stubRecorderFallback(fetchMock: ReturnType<typeof vi.fn>) {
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

it.each([true, false, undefined])(
  "opens only an available local recognizer when thread restriction is %s",
  async (restricted) => {
    const fetchMock = vi.fn();
    stubRecorderFallback(fetchMock);
    const start = vi.fn();
    class Recognition {
      static available = vi.fn(async () => (restricted ? "available" : "unavailable"));
      processLocally = false;
      onerror?: (event: { error: string }) => void;
      start() {
        start(this.processLocally);
        this.onerror?.({ error: "language-not-supported" });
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
      expect(dictation.state.error).toContain("solo sul dispositivo");
    }
    dictation.stop();
  },
);
