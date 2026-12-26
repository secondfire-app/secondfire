import { randomUUID } from "node:crypto";
import { asSystem, createDb, runAsTenant } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { waitCache } from "./secondfire-live-cache.js";

it.skipIf(!process.env.VERIFY_DATABASE || !process.env.DATABASE_URL)(
  "claims a fixed clip once across simultaneous calls and removes it with the connection",
  async () => {
    const db = createDb(process.env.DATABASE_URL!);
    const admin = asSystem(db.prisma);
    const userId = randomUUID(),
      spaceId = randomUUID(),
      credential = randomUUID();
    const actor = { userId, spaceId };
    try {
      await admin.user.create({
        data: { id: userId, email: `${userId}@example.invalid`, name: "Fixture" },
      });
      await admin.userVoiceCredential.create({
        data: { id: credential, userId, provider: "fixture", secretId: "fixture" },
      });
      const play = waitCache(db.prisma, actor, credential);
      const render = vi.fn(async () => "AQI=");
      const request = () => play("a", "it", "Wait", render);
      await Promise.all([request(), request()]);
      expect(await waitCache(db.prisma, actor, credential)("a", "it", "Wait", render)).toBe("AQI=");
      expect(render).toHaveBeenCalledOnce();
      await play("b", "it", "Wait", render);
      await play("a", "en", "Wait", render);
      await play("a", "it", "New", render);
      expect(render).toHaveBeenCalledTimes(4);
      const failed = vi.fn(async () => undefined);
      await play("c", "it", "Wait", failed);
      await play("c", "it", "Wait", failed);
      expect(failed).toHaveBeenCalledOnce();
      const read = () =>
        db.prisma.$queryRaw`SELECT pcm FROM pilot_voice_cues WHERE credential=${credential}`;
      expect(await runAsTenant({ spaceId, userId: randomUUID() }, read)).toEqual([]);
      expect(await runAsTenant(actor, read)).toHaveLength(5);
      await admin.userVoiceCredential.delete({ where: { id: credential } });
      expect(await runAsTenant(actor, read)).toEqual([]);
    } finally {
      await admin.user.deleteMany({ where: { id: userId } });
      await db.pool.end();
    }
  },
);
