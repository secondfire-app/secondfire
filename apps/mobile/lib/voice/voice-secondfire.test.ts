import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { fetchServer } from "../api/server-headers";
import { voiceForBot } from "./bot-voices";
import { queueSpeech, speakText, stopVoicePlayback } from "./voice";
import { speechStarts } from "./voice-secondfire";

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
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: async () => "en-US",
  getActiveUiLocale: () => "it",
}));
vi.mock("../settings/ai-consent", () => ({ promptAiConsent: vi.fn() }));
vi.mock("./bot-voices", () => ({
  botVoiceChoices: () => 0,
  deviceVoices: vi.fn(async () => [
    { identifier: "ada", language: "it-IT" },
    { identifier: "grace", language: "en-US" },
  ]),
  voiceForBot: vi.fn(async () => "ada"),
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

const call = { botId: "bot-1", callId: "call-1" };
const line = "Venerdì è libero.";
const prepared = () =>
  vi.mocked(rpc).mockImplementation((async (_path: string, { text }: { text: string }) => ({
    ready: true,
    utterances: [text],
  })) as never);
const serverSays = (status: number, body: object = {}) =>
  vi
    .mocked(fetchServer)
    .mockImplementation(async () => new Response(JSON.stringify(body), { status }));

it("says a call's reply with the phone's own voice, without paying for it twice", async () => {
  prepared();
  serverSays(502);
  await expect(queueSpeech(line, call)).resolves.toBe(true);
  expect(fetchServer).toHaveBeenCalledOnce();
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith(line, expect.anything());
  stopVoicePlayback();

  // Reading a message aloud outside a call still reports the failure on screen.
  await expect(queueSpeech(line, { botId: "bot-1" })).rejects.toThrow();
  expect(speech.speak).toHaveBeenCalledOnce();
});

it("asks for the reply again when the server says it never left", async () => {
  prepared();
  serverSays(502, { code: "VOICE_NOT_SENT" });
  await expect(queueSpeech(line, call)).resolves.toBe(true);
  expect(fetchServer).toHaveBeenCalledTimes(2);
});

it.each([401, 402, 403])("shows a %i refusal instead of speaking over it", async (status) => {
  prepared();
  serverSays(status, { error: "Refused." });
  await expect(queueSpeech(line, call)).rejects.toThrow("Refused.");
  expect(speech.speak).not.toHaveBeenCalled();
});

it.each([
  ["ada", { language: "it-IT", voice: "ada" }],
  ["grace", { language: "it-IT", voice: undefined }],
])("falls back in the call's language when the bot's phone voice is %s", async (own, heard) => {
  vi.mocked(voiceForBot).mockResolvedValue(own);
  prepared();
  serverSays(502);
  await queueSpeech(line, call);
  const spoken = speech.speak.mock.lastCall?.[1] as { language?: string; voice?: string };
  expect({ language: spoken.language, voice: spoken.voice }).toEqual(heard);
});

it("says a call's reply even when the network drops before the text is prepared", async () => {
  vi.mocked(rpc).mockRejectedValue(new TypeError("Network request failed"));
  await expect(queueSpeech("Va bene.", call)).resolves.toBe(true);
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith("Va bene.", expect.anything());
  expect(fetchServer).not.toHaveBeenCalled();
});

it("tells the wait line and the reply queued behind it when each one starts", async () => {
  const starts: string[] = [];
  const playing: { onStart: () => void; onDone: () => void }[] = [];
  speech.speak.mockImplementation((_text, options) => {
    playing.push(options as never);
  });
  const queue = (text: string) =>
    queueSpeech(text, { ...call, localOnly: true, onPlaybackStart: () => starts.push(text) });
  const said = [queue("Un attimo."), queue(line)];
  await vi.waitFor(() => expect(playing).toHaveLength(1));
  playing[0]?.onStart();
  playing[0]?.onDone();
  await vi.waitFor(() => expect(playing).toHaveLength(2));
  expect(starts).toEqual(["Un attimo."]);
  playing[1]?.onStart();
  expect(starts).toEqual(["Un attimo.", line]);
  playing[1]?.onDone();
  await Promise.all(said);
});

it("measures cuts against the prepared summary once, even when it has several clips", async () => {
  const starts = speechStarts();
  const heard = vi.fn();
  const feed = starts.feed({
    prepare: async () => ["A short summary.", "One more line."],
    render: async (text) => text,
    play: async () => starts.started(),
  });
  starts.expect(heard);
  await feed.push("A long saved answer that will be summarized before playback.");
  expect(heard).toHaveBeenCalledExactlyOnceWith("A short summary. One more line.");
});
