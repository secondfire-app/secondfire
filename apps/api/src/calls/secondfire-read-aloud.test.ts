import { afterEach, expect, it, vi } from "vitest";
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
