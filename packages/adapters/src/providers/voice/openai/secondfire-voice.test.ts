import { afterEach, expect, it, vi } from "vitest";
import { OpenAIVoiceProvider } from "./openai-voice.js";
import { openAiLiveMeter } from "./realtime-usage.js";

const context = {
  operationId: "voice",
  traceId: "voice",
  spaceId: "test",
  userId: "test",
  signal: new AbortController().signal,
};
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("stops direct speech at the deadline before sending text", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 6) - 1);
  const send = vi.fn(async () => new Response(new Uint8Array([1])));
  vi.stubGlobal("fetch", send);
  const speak = () =>
    new OpenAIVoiceProvider().synthesize(
      { apiKey: "fixture", text: "hello", voiceId: "marin" },
      context,
    );
  await speak();
  now.mockReturnValue(Date.UTC(2027, 0, 6));
  await expect(speak()).rejects.toThrow(/Voice settings/);
  expect(send).toHaveBeenCalledOnce();
});

it("adds completed transcription seconds to the matching live turn", () => {
  const meter = openAiLiveMeter("gpt-realtime-2.1", false);
  meter.record("input_audio_buffer.committed", undefined, "turn");
  meter.record("response.done", {
    input_tokens: 1,
    output_tokens: 1,
    input_token_details: { audio_tokens: 1, text_tokens: 0, cached_tokens: 0 },
    output_token_details: { audio_tokens: 1, text_tokens: 0 },
  });
  expect(meter.read()).toBeUndefined();
  meter.record(
    "conversation.item.input_audio_transcription.completed",
    { type: "duration", seconds: 3 },
    "turn",
  );
  expect(meter.read()).toMatchObject({ transcriptionMicros: 225, estimatedMicros: 321 });
});
