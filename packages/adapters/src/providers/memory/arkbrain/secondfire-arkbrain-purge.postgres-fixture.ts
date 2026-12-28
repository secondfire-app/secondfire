import { parseRetryAfter } from "@secondfire/core";
import { Client } from "pg";
import { expect, vi } from "vitest";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { purgeEvents } from "./arkbrain-event-purges.js";

export async function assertStudioAceroBatches(
  dsn: string,
  tenantId: string,
  scopeId: string,
  client: ArkbrainClient,
  marker: string,
) {
  const db = new Client({ connectionString: dsn });
  await db.connect();
  const liveFetch = globalThis.fetch;
  const replies: {
    status: number;
    code?: string;
    remaining?: number;
    retryAfterMs?: number;
  }[] = [];
  const count = async () => {
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM memory.events WHERE tenant_id=$1 AND metadata->>'koalaPurgeFixture'=$2",
      [tenantId, marker],
    );
    return rows[0]?.count;
  };
  let beforeRetry: number | undefined;
  try {
    await db.query(`
      CREATE SEQUENCE memory.secondfire_test_purge_attempt;
      CREATE FUNCTION memory.secondfire_test_purge_delay() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
      DECLARE attempt bigint;
      BEGIN
        IF OLD.metadata ? 'koalaPurgeFixture' THEN
          attempt := nextval('memory.secondfire_test_purge_attempt');
          IF attempt = 2 THEN
            PERFORM pg_sleep(12);
          ELSIF attempt = 3 THEN
            PERFORM pg_sleep(1);
          END IF;
        END IF;
        RETURN OLD;
      END;
      $$;
      CREATE TRIGGER secondfire_test_purge_delay BEFORE DELETE ON memory.events
      FOR EACH ROW EXECUTE FUNCTION memory.secondfire_test_purge_delay();
    `);
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock_shared(memory.tenant_lock_key($1))", [tenantId]);
    const probe = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const response = await liveFetch(input, init);
      if (String(input).endsWith("/v1/events/purge")) {
        const { code, remaining } = (await response.clone().json()) as {
          code?: string;
          remaining?: number;
        };
        replies.push({
          status: response.status,
          code,
          remaining,
          retryAfterMs: parseRetryAfter(response.headers.get("Retry-After")),
        });
        if (code === "tenant_busy") {
          beforeRetry = await count();
          await db.query("COMMIT");
        }
      }
      return response;
    });
    try {
      await expect(
        purgeEvents(client, scopeId, { koalaPurgeFixture: marker }),
      ).resolves.toMatchObject({
        remaining: 0,
      });
    } finally {
      probe.mockRestore();
    }
    expect(beforeRetry).toBe(5);
    expect(replies[0]).toMatchObject({ status: 503, code: "tenant_busy", retryAfterMs: 10_000 });
    expect(replies[1]).toMatchObject({ status: 503, code: "unavailable" });
    expect(replies.some(({ status, remaining }) => status === 200 && (remaining ?? 0) > 0)).toBe(
      true,
    );
    expect(replies.at(-1)).toMatchObject({ remaining: 0 });
    await expect(count()).resolves.toBe(0);
  } finally {
    await db.query("ROLLBACK");
    await db.query(`
      DROP TRIGGER IF EXISTS secondfire_test_purge_delay ON memory.events;
      DROP FUNCTION IF EXISTS memory.secondfire_test_purge_delay();
      DROP SEQUENCE IF EXISTS memory.secondfire_test_purge_attempt;
    `);
    await db.end();
  }
}
