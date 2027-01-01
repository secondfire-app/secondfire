import { afterEach, expect, it, vi } from "vitest";
import { listen, localRecognitionStatus, stop } from "./dictation";

const secure = vi.hoisted(() => ({ value: null as string | null }));
const expoStart = vi.hoisted(() => vi.fn());
const platform = vi.hoisted(() => ({
  OS: "ios" as "ios" | "android",
  Version: "26" as string | number,
}));

vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => secure.value,
}));
vi.mock("expo-audio", () => ({
  AudioModule: {
    requestRecordingPermissionsAsync: async () => ({ granted: true }),
  },
}));
vi.mock("expo-speech-recognition", () => ({
  ExpoSpeechRecognitionModule: {
    start: expoStart,
    stop: vi.fn(),
    abort: vi.fn(),
    isRecognitionAvailable: () => true,
    requestPermissionsAsync: async () => ({ granted: true }),
    getPermissionsAsync: async () => ({ granted: true }),
    getSupportedLocales: async () => ({ locales: [], installedLocales: [] }),
    supportsOnDeviceRecognition: () => false,
    supportsRequiredOnDeviceRecognition: () => false,
    getAudioSessionCategoryAndOptionsIOS: () => ({
      category: "playAndRecord",
      categoryOptions: [],
      mode: "default",
    }),
    addListener: () => ({ remove: () => undefined }),
  },
}));
vi.mock("./tinyasr-models", async () => {
  const actual = await vi.importActual<typeof import("./tinyasr-models")>("./tinyasr-models");
  return {
    ...actual,
    ensureTinyAsrPackDownloaded: vi.fn(async () => ({ asrPath: "/asr", vadPath: "/vad" })),
  };
});

type Native = {
  isNativeAvailable?: boolean;
  isLocaleAvailable?: (lang: string) => Promise<boolean>;
  start: ReturnType<typeof vi.fn>;
  stop: () => void;
  abort: () => void;
  addListener: () => { remove: () => void };
  loadModel?: ReturnType<typeof vi.fn>;
  unloadModel?: () => Promise<void>;
};

function installNative(kind: "tinyasr" | "apple" | "none", available = true) {
  const start = vi.fn(async () => undefined);
  const module: Native = {
    start,
    stop: () => undefined,
    abort: () => undefined,
    addListener: () => ({ remove: () => undefined }),
  };
  const modules: Record<string, Native | undefined> = {};
  if (kind === "tinyasr") {
    modules.RakazoTinyAsr = {
      ...module,
      isNativeAvailable: true,
      loadModel: vi.fn(async () => undefined),
      unloadModel: async () => undefined,
    };
  }
  if (kind === "apple") {
    modules.RakazoAppleSpeech = {
      ...module,
      isLocaleAvailable: async (lang) => available && lang === "en-US",
    };
  }
  (globalThis as { expo?: { modules?: Record<string, Native | undefined> } }).expo = { modules };
  return start;
}

afterEach(() => {
  stop();
  secure.value = null;
  expoStart.mockClear();
  platform.OS = "ios";
  platform.Version = "26";
  delete (globalThis as { expo?: unknown }).expo;
});

it("uses Apple for both the check and the private listen on the same language", async () => {
  platform.OS = "ios";
  const start = installNative("apple");
  await expect(localRecognitionStatus("en-US")).resolves.toBe("ready");
  const onLocalUnavailable = vi.fn();
  await listen({
    lang: "en-US",
    localOnly: true,
    onFinal: vi.fn(),
    onLocalUnavailable,
  });
  expect(onLocalUnavailable).not.toHaveBeenCalled();
  expect(start).toHaveBeenCalledWith("en-US");
  expect(expoStart).not.toHaveBeenCalled();
});

it("uses TinyASR for a private chat and a normal one on iOS and Android", async () => {
  secure.value = "tinyasr";
  for (const os of ["ios", "android"] as const) {
    stop();
    platform.OS = os;
    platform.Version = os === "android" ? 34 : "26";
    const start = installNative("tinyasr");
    const onLocalUnavailable = vi.fn();
    await listen({
      lang: "en-US",
      localOnly: true,
      onFinal: vi.fn(),
      onLocalUnavailable,
    });
    expect(onLocalUnavailable).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(start).toHaveBeenCalledWith("en"));
    expect(expoStart).not.toHaveBeenCalled();

    start.mockClear();
    await listen({ lang: "en-US", onFinal: vi.fn(), onLocalUnavailable });
    await vi.waitFor(() => expect(start).toHaveBeenCalledWith("en"));
    expect(onLocalUnavailable).not.toHaveBeenCalled();
  }
});

it("keeps today's refusal when no local engine is proven", async () => {
  const { Platform } = await import("react-native");
  Platform.OS = "ios";
  installNative("none");
  const onLocalUnavailable = vi.fn();
  await listen({
    lang: "en-US",
    localOnly: true,
    onFinal: vi.fn(),
    onLocalUnavailable,
  });
  expect(onLocalUnavailable).toHaveBeenCalledOnce();
  expect(expoStart).not.toHaveBeenCalled();
});
