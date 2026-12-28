import {
  localCallLanguageMissing,
  localCallRecognitionUnavailable,
} from "@secondfire/secondfire-brand/voice";
import { afterEach, expect, it, vi } from "vitest";
import { setSpeechRecognizer } from "../voice/dictation";
import { localCallUnavailableReason } from "./local-call-secondfire";

vi.mock("react-native", () => ({ Platform: { OS: "android", Version: 33 } }));
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "it",
  getActiveUiLocale: () => "it",
}));
vi.mock("../voice/bot-voices", () => ({
  deviceVoices: async () => [{ identifier: "it-IT-local", name: "Alice", language: "it-IT" }],
}));

afterEach(() => {
  setSpeechRecognizer(null);
});

const androidRecognizer = (opts: { supported: boolean; installedLocales?: string[] }) => ({
  start: vi.fn(),
  stop: vi.fn(),
  abort: vi.fn(),
  isRecognitionAvailable: () => true,
  supportsOnDeviceRecognition: () => opts.supported,
  requestPermissionsAsync: async () => ({ granted: true }),
  getSupportedLocales: async () => ({
    locales: ["it-IT", "en-US"],
    installedLocales: opts.installedLocales ?? [],
  }),
  getAudioSessionCategoryAndOptionsIOS: () => ({
    category: "playAndRecord",
    categoryOptions: [],
    mode: "default",
  }),
  addListener: () => ({ remove: () => undefined }),
});

it("asks to download the language on Android when on-device recognition exists but the language is missing", async () => {
  setSpeechRecognizer(androidRecognizer({ supported: true, installedLocales: ["en-US"] }));

  const reason = await localCallUnavailableReason();

  expect(reason).toBe(localCallLanguageMissing);
  expect(reason).toContain("Scarica la lingua");
  expect(reason).toContain("Impostazioni");
  expect(reason).not.toContain("non supporta");
});

it("reports unsupported on Android when on-device recognition is absent", async () => {
  setSpeechRecognizer(androidRecognizer({ supported: false, installedLocales: [] }));

  const reason = await localCallUnavailableReason();

  expect(reason).toBe(localCallRecognitionUnavailable);
});
