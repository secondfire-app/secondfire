import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { jsonResponse, mockSecureStore } from "../api/api-test-helpers";
import { productionDeps } from "../calls/call-deps";
import { promptAiConsent } from "../settings/ai-consent";

const speech = vi.hoisted(() => ({
  speak: vi.fn((_text: string, opts: { onDone?: () => void }) => opts.onDone?.()),
  stop: vi.fn(async () => undefined),
  getAvailableVoicesAsync: vi.fn(async () => []),
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Alert: { alert: vi.fn() } }));
vi.mock("expo-audio", () => ({
  createAudioPlayer: vi.fn(),
  setAudioModeAsync: vi.fn(async () => undefined),
  setIsAudioActiveAsync: vi.fn(async () => undefined),
}));
vi.mock("expo-file-system", () => ({ File: vi.fn(), Paths: { cache: "/tmp", document: "/tmp" } }));
vi.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "it-IT" }] }));
vi.mock("expo-speech", () => speech);
vi.mock("../settings/ai-consent", () => ({
  promptAiConsent: vi.fn(),
  promptPageRevisionConsent: vi.fn(),
}));
vi.mock("../notifications/live-notifications", () => ({
  resumeLiveNotifications: vi.fn(async () => undefined),
  stopLiveNotifications: vi.fn(async () => undefined),
}));
vi.mock("../api/network-cache", () => ({ clearNetworkCache: vi.fn() }));
vi.mock("./voice-clip", () => ({
  microphonePermission: vi.fn(),
  recordClip: vi.fn(),
  SILENCE_HANG_MS: 1_200,
  transcribeClip: vi.fn(),
}));
vi.mock("./dictation", () => ({ available: vi.fn(), listen: vi.fn() }));
vi.mock("../calls/call-sounds", () => ({
  loadCallSoundsEnabled: vi.fn(),
  playCallCue: vi.fn(),
  preloadWaitSound: vi.fn(),
  releaseWaitSound: vi.fn(),
  startWaitSound: vi.fn(async () => undefined),
  stopWaitSound: vi.fn(),
}));

let agreed: boolean;
/** Included speech checks the agreement again on the server; a personal key does not. */
let included: boolean;
/** Everything a voice service would have received. */
let spoken: string[];

beforeEach(() => {
  mockSecureStore(new Map());
  agreed = false;
  included = false;
  spoken = [];
  vi.mocked(promptAiConsent).mockReset().mockResolvedValue(false);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: { body?: string }) => {
      const path = new URL(String(url)).pathname;
      const body = init?.body ? JSON.parse(init.body) : {};
      if (path === "/rpc/aiConsent/status")
        return jsonResponse({
          json: {
            scope: "account-space",
            version: "test",
            recipients: [
              { key: "voice", name: "Voice", use: "voice", detail: "", allowed: agreed },
            ],
          },
        });
      if (path === "/rpc/aiConsent/allow") agreed = true;
      if (path === "/rpc/voice/prepare")
        return jsonResponse({ json: { ready: true, utterances: [body.json.text] } });
      if (path !== "/api/voice/speak") return jsonResponse({ json: { runId: "run-1" } });
      if (included && !agreed)
        return new Response(
          JSON.stringify({ error: "Review voice data sharing.", code: "AI_CONSENT_REQUIRED" }),
          { status: 403 },
        );
      spoken.push(body.text);
      return new Response("{}", { status: 502 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const call = () =>
  productionDeps({
    callId: "call-1",
    generation: 0,
    threadId: "thread",
    autoLanguage: () => false,
    requestContext: { apiBase: "https://example.invalid", headers: {}, sessionGeneration: 0 },
    onUnauthorized: vi.fn(),
    onFeedLost: vi.fn(),
  });

it.each([
  ["a personal key", false],
  ["the included voice", true],
])("asks before a reply or goodbye reaches %s, and a no keeps every word here", async (_n, own) => {
  included = own;
  for (const queue of [true, false]) {
    const deps = call();
    await expect(deps.speak("bot", "Friday is free.", queue)).rejects.toThrow();
    deps.stopSpeaking();
  }
  expect(promptAiConsent).toHaveBeenCalledTimes(2);
  expect(spoken).toEqual([]);
  expect(speech.speak).not.toHaveBeenCalled();
});

it("sends the reply once the person agrees", async () => {
  const answer = deferred<boolean>();
  vi.mocked(promptAiConsent).mockReturnValue(answer.promise);
  const said = call().speak("bot", "Friday is free.");
  await vi.waitFor(() => expect(promptAiConsent).toHaveBeenCalledOnce());
  expect(spoken).toEqual([]);
  answer.resolve(true);
  await said;
  expect(spoken).toContain("Friday is free.");
});

it("shows that the agreement was withdrawn while the reply was on its way", async () => {
  included = true;
  agreed = true;
  const reply = call();
  const fetched = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (...args) => {
    if (String(args[0]).endsWith("/api/voice/speak")) agreed = false;
    return fetched?.(...args) as Promise<Response>;
  });
  await expect(reply.speak("bot", "Friday is free.")).rejects.toThrow("Review voice data sharing.");
  expect(speech.speak).not.toHaveBeenCalled();
});
