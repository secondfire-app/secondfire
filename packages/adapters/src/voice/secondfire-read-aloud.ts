import { ClientError } from "@secondfire/core";

// https://developers.openai.com/api/docs/deprecations
const shutdown = Date.UTC(2027, 0, 6);
const speechModels = new Set([
  "tts-1",
  "tts-1-hd",
  "gpt-4o-mini-tts",
  "gpt-4o-mini-tts-2025-03-20",
  "gpt-4o-mini-tts-2025-12-15",
]);

export function directSpeechServer(endpoint?: string, model?: string) {
  if (!endpoint || !model || !speechModels.has(model)) return false;
  return (
    URL.canParse(endpoint) && new URL(endpoint).hostname.replace(/\.$/, "") === "api.openai.com"
  );
}

export function assertOpenAISpeech() {
  if (Date.now() >= shutdown)
    throw new ClientError(
      "BAD_REQUEST",
      "OpenAI no longer reads messages aloud. Choose another provider in Voice settings.",
      "READ_ALOUD_UNAVAILABLE",
    );
}

export function assertCompatibleSpeech(server: { baseUrl: string; ttsModel: string }) {
  if (directSpeechServer(server.baseUrl, server.ttsModel)) assertOpenAISpeech();
}
