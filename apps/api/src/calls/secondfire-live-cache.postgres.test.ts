import { randomUUID } from "node:crypto";
import { deferred } from "@secondfire/core/test-async";
import { asSystem, createDb, runAsTenant } from "@secondfire/db";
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
      const age = (hours: number) =>
        runAsTenant(
          actor,
          () =>
            db.prisma.$executeRaw`UPDATE pilot_voice_cues
          SET reserved_at=clock_timestamp() - ${hours} * interval '1 hour'
          WHERE credential=${credential}`,
        );
      const retry = () => waitCache(db.prisma, actor, credential)("c", "it", "Wait", failed);
      await age(23);
      await retry();
      expect(failed).toHaveBeenCalledOnce();
      for (const count of [2, 3, 3]) {
        await age(24);
        await Promise.all([retry(), retry()]);
        expect(failed).toHaveBeenCalledTimes(count);
      }
      expect(await request()).toBe("AQI=");
      expect(render).toHaveBeenCalledTimes(4);

      // Simulate a process that disappears after claiming and later resumes.
      const pending = deferred<string>();
      const claimed = deferred();
      const abandoned = play("d", "it", "Wait", () => {
        claimed.resolve();
        return pending.promise;
      });
      await claimed.promise;
      const recover = () => waitCache(db.prisma, actor, credential)("d", "it", "Wait", render);
      expect(await recover()).toBeUndefined();
      await age(24);
      expect(await recover()).toBe("AQI=");
      pending.resolve("AwQ=");
      expect(await abandoned).toBeUndefined();
      expect(await recover()).toBe("AQI=");
      expect(render).toHaveBeenCalledTimes(5);
      const read = () =>
        db.prisma.$queryRaw`SELECT pcm FROM pilot_voice_cues WHERE credential=${credential}`;
      expect(await runAsTenant({ spaceId, userId: randomUUID() }, read)).toEqual([]);
      expect(await runAsTenant(actor, read)).toHaveLength(6);
      await admin.userVoiceCredential.delete({ where: { id: credential } });
      expect(await runAsTenant(actor, read)).toEqual([]);
    } finally {
      await admin.user.deleteMany({ where: { id: userId } });
      await db.pool.end();
    }
  },
);
