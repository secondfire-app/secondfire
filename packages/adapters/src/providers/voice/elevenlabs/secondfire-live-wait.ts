import type { RealtimeVoiceSessionRequest } from "@secondfire/adapter-kit";
import { callLines, deadlineSignal } from "@secondfire/core";
import { saysLine, spokenWords } from "../../../calls/secondfire-spoken-words.js";
import { readVoiceJson } from "../../../voice/voice-http.js";

export function prepareWait(
  { cacheWait, voiceId, apiKey, language: requested }: RealtimeVoiceSessionRequest,
  language: string,
  format: string,
) {
  if (!cacheWait || !voiceId) return;
  const line = callLines(requested, language).wait;
  return cacheWait(voiceId, language, line, async () => {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=${format}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "xi-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ text: line, model_id: "eleven_flash_v2_5", language_code: language }),
      // The cached clip belongs to the connection and can outlive this call.
      signal: deadlineSignal(8000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return;
    }
    const body = (await readVoiceJson(res, { maxBytes: 300000 })) as {
      audio_base64?: string;
      normalized_alignment?: { characters?: string[] };
    } | null;
    const chars = body?.normalized_alignment?.characters;
    const pcm = body?.audio_base64;
    if (
      !Array.isArray(chars) ||
      !chars.every((c) => typeof c === "string") ||
      !saysLine(spokenWords(chars.join("")), line)
    )
      return;
    if (typeof pcm !== "string" || !pcm || pcm.length > 256000) return;
    const bytes = Buffer.from(pcm, "base64");
    if (bytes.length % 2 || bytes.toString("base64") !== pcm || !bytes.some(Boolean)) return;
    return pcm;
  }).catch(() => undefined);
}
