import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { queueSpeech, speakText, stopVoicePlayback } from "./voice";

const speech = vi.hoisted(() => ({
  speak: vi.fn((_text: string, opts: { onDone?: () => void }) => opts.onDone?.()),
  stop: vi.fn(async () => undefined),
  pause: vi.fn(async () => undefined),
  resume: vi.fn(async () => undefined),
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-audio", () => ({
  createAudioPlayer: vi.fn(),
  setAudioModeAsync: vi.fn(async () => undefined),
  setIsAudioActiveAsync: vi.fn(async () => undefined),
}));
vi.mock("expo-file-system", () => ({ File: vi.fn(), Paths: { cache: "/tmp" } }));
vi.mock("expo-speech", () => speech);
vi.mock("../api/api", () => ({
  aiConsentCoalesceKey: () => "k",
  allowPromptedAiConsent: vi.fn(),
  captureApiRequestContext: vi.fn(async () => ({
    apiBase: "https://example.invalid",
    headers: {},
    sessionGeneration: 1,
  })),
  rpc: vi.fn(),
}));
vi.mock("../api/api-server", () => ({ subscribeConfirmedSpaceSwitch: vi.fn() }));
vi.mock("../api/server-headers", () => ({ fetchServer: vi.fn() }));
vi.mock("../api/session", () => ({ subscribeSessionGeneration: vi.fn() }));
vi.mock("../calls/speech-rate-preference", () => ({
  loadSpeechRate: vi.fn(async () => 1),
  speechRate: () => 1,
  subscribeSpeechRate: vi.fn(),
}));
vi.mock("../i18n/i18n", () => ({ getActiveUiLocale: () => "it" }));
vi.mock("../settings/ai-consent", () => ({ promptAiConsent: vi.fn() }));
vi.mock("./bot-voices", () => ({
  botVoiceChoices: () => 0,
  voiceForBot: vi.fn(async () => "it-IT-local"),
}));
vi.mock("./device-voice", () => ({
  loadDeviceVoiceEnabled: vi.fn(async () => false),
  subscribeDeviceVoiceChoice: vi.fn(),
}));

afterEach(() => {
  stopVoicePlayback();
  vi.clearAllMocks();
});

it("speaks on-device when localOnly is true even if device voice setting is off", async () => {
  await expect(speakText("Ciao", { botId: "bot-1", localOnly: true })).resolves.toBe(true);
  expect(speech.speak).toHaveBeenCalledOnce();
  expect(rpc).not.toHaveBeenCalled();

  speech.speak.mockClear();
  await expect(queueSpeech("Seconda frase.", { botId: "bot-1", localOnly: true })).resolves.toBe(
    true,
  );
  expect(speech.speak).toHaveBeenCalledOnce();
  expect(rpc).not.toHaveBeenCalled();
});
