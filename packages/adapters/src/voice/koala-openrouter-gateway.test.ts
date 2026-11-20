import { afterEach, expect, it, vi } from "vitest";
import { KoalaModelGateway, koalaUnclassifiedRule } from "../koala-model-gateway.js";
import { createVoiceProvider } from "./voice-factory.js";

const context = {
  operationId: "invented-voice-operation",
  traceId: "invented-trace",
  spaceId: "invented-space",
  userId: "invented-person",
  signal: new AbortController().signal,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ["synthesis", undefined, "mistralai/voxtral-mini-tts-2603"],
  ["synthesis", "invented/tts", "invented/tts"],
  ["transcription", undefined, "openai/whisper-large-v3"],
  ["transcription", "invented/stt", "invented/stt"],
] as const)(
  "gates OpenRouter %s and audits the actual model %s",
  async (operation, model, actualModel) => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth");
    const store = {
      begin: vi.fn().mockResolvedValue(undefined),
      end: vi.fn().mockResolvedValue(undefined),
    };
    const gateway = new KoalaModelGateway(store, koalaUnclassifiedRule);
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      operation === "synthesis"
        ? new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } })
        : Response.json({ text: "Dati inventati", usage: { seconds: 1 } }),
    );
    vi.stubGlobal("fetch", fetch);
    const invoke = (configured: boolean) => {
      const provider = createVoiceProvider("openrouter", {
        gateway,
        ...(configured
          ? {
              synthesisDestinations: [{ provider: "openrouter", model: actualModel }],
              transcriptionDestinations: [{ provider: "openrouter" }],
            }
          : {}),
      });
      return operation === "synthesis"
        ? provider.synthesize(
            { text: "Dati inventati", voiceId: "invented-voice", apiKey: "invented-key", model },
            context,
          )
        : provider.transcribe!(
            { audio: new Uint8Array([1]), mimeType: "audio/webm", apiKey: "invented-key", model },
            context,
          );
    };
    await expect(invoke(false)).rejects.toThrow("non configurato");
    expect(fetch).not.toHaveBeenCalled();
    await invoke(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = fetch.mock.calls[0]![1]!.body;
    expect(body instanceof FormData ? body.get("model") : JSON.parse(String(body)).model).toBe(
      actualModel,
    );
    expect(store.begin).toHaveBeenLastCalledWith(
      expect.objectContaining({ usedProvider: "openrouter", usedModel: actualModel, reason: null }),
    );
  },
);
