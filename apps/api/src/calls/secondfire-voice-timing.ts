import { randomUUID } from "node:crypto";
import type { VoiceTiming } from "@rakazo/contracts";
import { getLogger, withoutLogContext } from "@rakazo/logging";

/** Legacy clients send a single timing sample with no call identifier. Don't infer a link by user. */
export function recordVoiceTiming(input: VoiceTiming) {
  const { mode, outcome, elapsedMs, replyReadyMs, firstAudioReceivedMs, playbackStartMs } = input;
  withoutLogContext(() =>
    getLogger().info("voice.playback", {
      key: randomUUID(),
      mode,
      outcome,
      elapsedMs,
      replyReadyMs,
      firstAudioReceivedMs,
      playbackStartMs,
      ...(mode === "regular" || mode === "fallback" ? { delegated: false } : {}),
    }),
  );
}
