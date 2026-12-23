import { randomUUID } from "node:crypto";
import type { AnalyticsSurface, VoiceTiming } from "@rakazo/contracts";
import { getLogger, withoutLogContext } from "@rakazo/logging";

/** Legacy clients send a single timing sample with no call identifier. Don't infer a link by user. */
export function recordVoiceTiming(input: VoiceTiming & { surface: AnalyticsSurface }) {
  const { mode, outcome, provider, surface } = input;
  const { elapsedMs, replyReadyMs, firstAudioReceivedMs, playbackStartMs } = input;
  withoutLogContext(() =>
    getLogger().info("voice.playback", {
      key: randomUUID(),
      mode,
      outcome,
      provider,
      device: surface,
      elapsedMs,
      replyReadyMs,
      firstAudioReceivedMs,
      playbackStartMs,
      ...(mode === "regular" || mode === "fallback" ? { delegated: false } : {}),
    }),
  );
}
