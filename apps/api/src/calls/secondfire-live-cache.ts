import { createHash } from "node:crypto";
import type { RealtimeVoiceSessionRequest } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { runAsTenant } from "@rakazo/db";

// Commit the claim before contacting a paid service. A missing clip after a
// failure uses the existing live reader, including on subsequent calls.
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
      const claimed =
        await db.$executeRaw`INSERT INTO pilot_voice_cues ("userId",credential,variant)
      VALUES (${userId},${credential},${variant}) ON CONFLICT DO NOTHING`;
      if (!claimed) {
        const [row] = await db.$queryRaw<{ pcm: string | null }[]>`SELECT pcm FROM pilot_voice_cues
        WHERE "userId"=${userId} AND credential=${credential} AND variant=${variant}`;
        return row?.pcm ?? undefined;
      }
      const pcm = await render();
      if (!pcm) return;
      const saved = await db.$executeRaw`UPDATE pilot_voice_cues SET pcm=${pcm}
      WHERE "userId"=${userId} AND credential=${credential} AND variant=${variant}`;
      return saved ? pcm : undefined;
    });
}
