import { randomUUID } from "node:crypto";
import { callTurnKey } from "@secondfire/adapters";
import type { AnalyticsSurface, VoiceTiming } from "@secondfire/contracts";
import { isCallClientNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { getLogger, withoutLogContext } from "@secondfire/logging";
import { windowCounter } from "../http/window-counter.js";

/** Far more turns than a person can take in a minute. */
const SAMPLES_PER_MINUTE = 60;
const samples = windowCounter(60_000);

/**
 * Logs what the app measured, under the server's own key when the sample names a turn this person
 * sent. Any other sample stands alone under a random key: no link is guessed from the user.
 */
export async function recordVoiceTiming(
  prisma: PrismaClient,
  userId: string,
  input: VoiceTiming & { surface: AnalyticsSurface },
): Promise<void> {
  if (samples(userId) > SAMPLES_PER_MINUTE) return;
  const { mode, outcome, provider, surface } = input;
  const { elapsedMs, replyReadyMs, firstAudioReceivedMs, playbackStartMs } = input;
  const { turn, heardMs, transcribeMs, cueStartMs } = input;
  const sent =
    turn &&
    isCallClientNonce(turn.clientNonce) &&
    (await prisma.message.findFirst({
      where: { threadId: turn.threadId, clientNonce: turn.clientNonce, authorUserId: userId },
      select: { id: true },
    }));
  withoutLogContext(() =>
    getLogger().info("voice.playback", {
      key: turn && sent ? callTurnKey(turn.clientNonce) : randomUUID(),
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
