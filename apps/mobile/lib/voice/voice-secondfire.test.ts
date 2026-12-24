import { AiConsentBlocked } from "@rakazo/core";
import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { fetchServer } from "../api/server-headers";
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

it("says a call's reply with the phone's own voice when the server has no audio", async () => {
  vi.mocked(rpc).mockResolvedValue({ ready: true, utterances: ["Venerdì è libero."] } as never);
  vi.mocked(fetchServer).mockImplementation(async () => new Response("{}", { status: 502 }));
  const reply = { botId: "bot-1", callId: "call-1" };
  await expect(queueSpeech("Venerdì è libero.", reply)).resolves.toBe(true);
  expect(fetchServer).toHaveBeenCalledTimes(2);
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith("Venerdì è libero.", expect.anything());
  stopVoicePlayback();

  // Reading a message aloud outside a call still reports the failure on screen.
  await expect(queueSpeech("Venerdì è libero.", { botId: "bot-1" })).rejects.toThrow();
  expect(speech.speak).toHaveBeenCalledOnce();
});

it("says a call's reply even when the network drops before the text is prepared", async () => {
  vi.mocked(rpc).mockRejectedValue(new TypeError("Network request failed"));
  vi.mocked(fetchServer).mockRejectedValue(new TypeError("Network request failed"));
  await expect(queueSpeech("Va bene.", { botId: "bot-1", callId: "call-1" })).resolves.toBe(true);
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith("Va bene.", expect.anything());
});

it("does not go around a refused question about voice data", async () => {
  vi.mocked(rpc).mockRejectedValue(new AiConsentBlocked());
  await expect(
    queueSpeech("Va bene.", { botId: "bot-1", callId: "call-1" }),
  ).rejects.toBeInstanceOf(AiConsentBlocked);
  expect(speech.speak).not.toHaveBeenCalled();
});
