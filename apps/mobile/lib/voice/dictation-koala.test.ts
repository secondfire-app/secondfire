import { afterEach, expect, it, vi } from "vitest";
import { listen, setSpeechRecognizer, stop } from "./dictation";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

afterEach(() => {
  stop();
  setSpeechRecognizer(null);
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
