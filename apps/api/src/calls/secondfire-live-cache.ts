import { createHash } from "node:crypto";
import type { RealtimeVoiceSessionRequest } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { runAsTenant } from "@secondfire/db";

// Claim before synthesis. A rejected clip or crashed worker spends one attempt.
// A late worker cannot overwrite the next attempt's result.
export function waitCache(
  db: PrismaClient,
  actor: { userId: string; spaceId: string },
  credential: string,
): NonNullable<RealtimeVoiceSessionRequest["cacheWait"]> {
  const { userId } = actor;
  return (voice, language, line, render) =>
    runAsTenant(actor, async () => {
      const variant = createHash("sha256")
        .update(JSON.stringify([voice, language, line]))
        .digest("hex");
      const [claim] = await db.$queryRaw<{ attempts: number }[]>`
        INSERT INTO pilot_voice_cues AS cue ("userId",credential,variant)
        VALUES (${userId},${credential},${variant})
        ON CONFLICT (credential,variant) DO UPDATE
        SET attempts=cue.attempts+1, reserved_at=clock_timestamp()
        WHERE cue.pcm IS NULL AND cue.attempts < 3
          AND cue.reserved_at <= clock_timestamp() - interval '24 hours'
        RETURNING attempts`;
      if (!claim) {
        const [row] = await db.$queryRaw<{ pcm: string | null }[]>`SELECT pcm FROM pilot_voice_cues
        WHERE "userId"=${userId} AND credential=${credential} AND variant=${variant}`;
        return row?.pcm ?? undefined;
      }
      const pcm = await render();
      if (!pcm) return;
      const saved = await db.$executeRaw`UPDATE pilot_voice_cues SET pcm=${pcm}
      WHERE "userId"=${userId} AND credential=${credential} AND variant=${variant}
        AND attempts=${claim.attempts} AND pcm IS NULL`;
      return saved ? pcm : undefined;
    });
}
