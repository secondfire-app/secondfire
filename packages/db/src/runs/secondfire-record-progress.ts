import { randomUUID } from "node:crypto";
import { isSecondfirePilot } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";
import type { PrismaClient } from "../database/client.js";
import type { ThreadEvents } from "../threads/events.js";

type Owner = { spaceId: string; userId: string };
type Job = Owner & { id: string };
type Progress = { done: number; total: number; expiresAt: Date };

export function recordProgressScope({ spaceId, userId }: Owner) {
  return `home-records:${JSON.stringify([spaceId, userId])}`;
}

/**
 * A tool may save or archive several rows. Report only completed items from the same
 * invocation. Fast batches need no writes. A display failure must never retry a tool.
 */
export function recordBatch(
  { prisma, events }: { prisma: PrismaClient; events: Pick<ThreadEvents, "publishSpaceChange"> },
  run: Job,
  fence: number,
  count?: number,
) {
  if (!isSecondfirePilot() || !count || count < 2) return;
  const total = count;
  const operation = randomUUID();
  let next = performance.now() + 400;
  let written = false;

  async function notify() {
    await bestEffort(
      "refresh the active record batch",
      Promise.resolve().then(() =>
        events.publishSpaceChange?.(recordProgressScope(run), "homeProgress"),
      ),
    );
  }
  return {
    async beforeNext(done: number) {
      if (!done || done >= total || performance.now() < next) return;
      next = performance.now() + 400;
      const saved = await bestEffort(
        "show confirmed rows on Home",
        prisma.$executeRaw`
          INSERT INTO pilot_record_progress
            (operation_id, run_id, fence, space_id, user_id, done, total, expires_at)
          SELECT ${operation}::uuid, id, "leaseFence", "spaceId", "userId",
                 ${done}, ${total}, clock_timestamp() + interval '30 seconds'
          FROM runs
          WHERE id = ${run.id} AND "spaceId" = ${run.spaceId} AND "userId" = ${run.userId}
            AND status = 'running' AND "leaseFence" = ${fence} AND "leaseExpiresAt" > clock_timestamp()
          ON CONFLICT (operation_id) DO UPDATE
            SET done = excluded.done, expires_at = excluded.expires_at
            WHERE pilot_record_progress.done < excluded.done`,
      );
      if (!saved) return;
      written = true;
      await notify();
    },
    async end() {
      if (!written) return;
      await bestEffort(
        "retire the completed record batch",
        prisma.$executeRaw`DELETE FROM pilot_record_progress WHERE operation_id = ${operation}::uuid`,
      );
      await notify();
    },
  };
}

/** Only an unambiguous operation of the current attempt can explain what the caller sees. */
export async function activeRecordProgress(prisma: PrismaClient, actor: Owner, visible: string[]) {
  const progress = new Map<string, Progress>();
  if (!visible.length || !isSecondfirePilot()) return progress;
  const rows = await prisma.$queryRaw<(Progress & { id: string })[]>`
    SELECT r.id, max(p.done) AS done, max(p.total) AS total,
           LEAST(max(p.expires_at), r."leaseExpiresAt" AT TIME ZONE 'UTC') AS "expiresAt"
    FROM runs r JOIN pilot_record_progress p ON r.id = p.run_id AND r."leaseFence" = p.fence
    WHERE r.id = ANY(${visible}::text[]) AND r.status = 'running'
      AND r."leaseExpiresAt" > clock_timestamp() AND p.expires_at > clock_timestamp()
      AND r."spaceId" = ${actor.spaceId} AND p.space_id = r."spaceId"
      AND r."userId" = ${actor.userId} AND p.user_id = r."userId"
    GROUP BY r.id HAVING count(*) = 1`;
  for (const row of rows) progress.set(row.id, row);
  return progress;
}
