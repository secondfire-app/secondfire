import { randomUUID } from "node:crypto";
import type { AnalyticsSurface, VoiceTiming } from "@rakazo/contracts";
import { getLogger, withoutLogContext } from "@rakazo/logging";

/** An app without turn keys sends a single sample with no identifier. Don't infer a link by user. */
export function recordVoiceTiming(input: VoiceTiming & { surface: AnalyticsSurface }) {
  const { mode, outcome, provider, surface } = input;
  const { elapsedMs, replyReadyMs, firstAudioReceivedMs, playbackStartMs } = input;
  const { turnKey, heardMs, transcribeMs, cueStartMs } = input;
  withoutLogContext(() =>
    getLogger().info("voice.playback", {
      key: turnKey ?? randomUUID(),
      mode,
      outcome,
      provider,
      device: surface,
      elapsedMs,
      heardMs,
      transcribeMs,
      cueStartMs,
      replyReadyMs,
      firstAudioReceivedMs,
      playbackStartMs,
      ...(mode === "regular" || mode === "fallback" ? { delegated: false } : {}),
    }),
  );
}
