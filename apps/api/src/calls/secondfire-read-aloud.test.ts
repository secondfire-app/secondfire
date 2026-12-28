import { afterEach, expect, it, vi } from "vitest";
import { deploymentVoiceFromEnv } from "../voice/deployment-config.js";
import { checkReadAloud, savedSpeechModel } from "./secondfire-read-aloud.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const before = Date.UTC(2027, 0, 6) - 1;
const target = { cred: { provider: "openai", speechModel: "" }, apiKey: "fixture" };

it("keeps an existing default until shutdown and excludes a newly selected call voice", () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(before);
  expect(checkReadAloud(target)).toBe(true);
  const speechModel = savedSpeechModel("openai", undefined, null, null);
  expect(() => checkReadAloud({ ...target, cred: { ...target.cred, speechModel } })).toThrow(
    /Voice settings/,
  );
  now.mockReturnValue(before + 1);
  expect(() => checkReadAloud(target)).toThrow(/Voice settings/);
});

it("checks the compatible endpoint as well as the model", () => {
  vi.spyOn(Date, "now").mockReturnValue(before + 1);
  const compatible = (baseUrl: string) =>
    checkReadAloud({
      cred: { provider: "openai-compatible" },
      apiKey: JSON.stringify({
        kind: "openai_compatible",
        baseUrl,
        ttsModel: "tts-1",
        sttModel: "fixture",
      }),
    });
  expect(compatible("https://speech.example.test/v1")).toBe(false);
  expect(() => compatible("https://api.openai.com/v1")).toThrow(/Voice settings/);
});

const legacyModels = [
  "whisper-1",
  "gpt-4o-transcribe",
  "gpt-4o-mini-transcribe",
  "gpt-4o-mini-transcribe-2025-03-20",
];

it.each(legacyModels)(
  "migrates %s and its rate together without changing the reservation",
  (model) => {
    const price = {
      unit: "characters",
      model: "tts-1",
      microsPerUnit: 15,
      maxRequestMicros: 80000,
      source: "https://prices.example.test",
      version: "test",
    };
    const migrated = deploymentVoiceFromEnv(
      JSON.stringify({
        provider: "openai",
        connection: { plaintext: "fixture-voice-key", sttModel: model },
        voiceId: "marin",
        pricing: { synthesize: price, transcribe: { ...price, model, unit: "tokens" } },
      }),
    );
    expect(migrated?.connection.sttModel).toBe("gpt-transcribe");
    expect(migrated?.pricing.transcribe).toMatchObject({
      model: "gpt-transcribe",
      unit: "seconds",
      microsPerUnit: 75,
      maxRequestMicros: 80000,
    });
  },
);
