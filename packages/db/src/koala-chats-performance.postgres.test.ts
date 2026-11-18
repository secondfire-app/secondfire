import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { createKoalaChatsTestDatabase } from "./koala-chats.test-support.js";
import { createKoalaChatsService } from "./koala-chats-service.js";
import { runAsTenant } from "./database/row-security.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("independent review performance with 2,000 chats and partial history", () => {
  let database: Awaited<ReturnType<typeof createKoalaChatsTestDatabase>>;
  let owner: Client;
  let app: Client;
  let runtime: ReturnType<typeof createDb>;
  const prefix = `chat-perf-${randomUUID()}`;
  const id = (value: string) => `${prefix}-${value}`;
  const plans: Record<string, unknown> = {};

  beforeAll(async () => {
    database = await createKoalaChatsTestDatabase();
    owner = new Client({ connectionString: database.migrationUrl });
    app = new Client({ connectionString: database.runtimeUrl });
    runtime = createDb(database.runtimeUrl, { encryptContent: false });
    await owner.connect();
    await app.connect();
    // The API establishes its runtime connection during startup. Measure that startup
    // separately; the list budget still includes the complete first chat transaction.
    const connectStart = performance.now();
    await runAsTenant(
      { spaceId: id("space"), userId: id("M") },
      () => runtime.prisma.$queryRaw`SELECT 1`,
    );
    plans.connectionMilliseconds = performance.now() - connectStart;
    for (const person of ["T", "M", "C"]) {
      await owner.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$1,$2,now())', [
        id(person),
        `${id(person)}@example.test`,
      ]);
    }
    await owner.query(
      'INSERT INTO organization (id,name,slug,"createdAt") VALUES ($1,$1,$1,now())',
      [id("space")],
    );
    await owner.query('INSERT INTO spaces (id,"organizationId",name) VALUES ($1,$1,$1)', [
      id("space"),
    ]);
    for (const person of ["T", "M", "C"]) {
      await owner.query(
        'INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES ($1,$2,$3,$4,now())',
        [id(`member-${person}`), id("space"), id(person), person === "T" ? "owner" : "member"],
      );
      await owner.query(
        'INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES ($1,$2,$2,$3,$4,now())',
        [
          id(`space-member-${person}`),
          id("space"),
          id(person),
          person === "T" ? "owner" : "member",
        ],
      );
    }
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Dense agent\',\'blue\',now())',
      [id("bot"), id("space"), id("T")],
    );
    for (const person of ["M", "C"]) {
      await owner.query(
        `INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level) VALUES ($1,$2,$3,'user',$4,'full')`,
        [id(`grant-${person}`), id("space"), id("bot"), id(person)],
      );
    }
    await owner.query(
      `INSERT INTO koala_access_privacy_history (id,"spaceId",policy,"changedByUserId","changedByName") VALUES ($1,$2,'owner',$3,'Owner')`,
      [id("policy"), id("space"), id("T")],
    );
    await owner.query('INSERT INTO threads (id,"spaceId","botId","userId") VALUES ($1,$2,$3,$4)', [
      id("primary"),
      id("space"),
      id("bot"),
      id("T"),
    ]);
    await owner.query(
      `INSERT INTO threads (id,"spaceId","botId","userId","isPrimary")
      SELECT $1||g,$2,$3,CASE WHEN g<=1000 THEN $4 ELSE $5 END,false FROM generate_series(1,1999) g`,
      [id("thread-"), id("space"), id("bot"), id("M"), id("C")],
    );
    await owner.query(
      `INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind)
      SELECT id,"spaceId","botId","userId","userId",'personal' FROM threads WHERE "spaceId"=$1 AND NOT "isPrimary"`,
      [id("space")],
    );
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt")
      SELECT $1||g,$2||(((g-1)%1999)+1),((g-1)/1999)::int,'user','[]',
        (clock_timestamp() AT TIME ZONE 'UTC')-CASE WHEN ((g-1)%1999)+1<=1000 THEN interval '0 hours' ELSE interval '1 hour' END
      FROM generate_series(1,45000) g`,
      [id("message-"), id("thread-")],
    );
    await owner.query(
      `INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,'Dense task','completed',now())`,
      [id("task"), id("space"), id("bot"), id("thread-1"), id("M")],
    );
    await owner.query(
      `INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId",status,trigger,"sourceMessageId","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'completed','user',$7,now())`,
      [id("run"), id("space"), id("bot"), id("thread-1"), id("M"), id("task"), id("message-1")],
    );
    await owner.query(
      `INSERT INTO events (id,"spaceId","botId","threadId",seq,type,payload,"runId")
      SELECT $1||g,$2,$3,$4,g,'thread.message.created',jsonb_build_object('messageId',$5::text),$6 FROM generate_series(1,10000) g`,
      [id("event-"), id("space"), id("bot"), id("thread-1"), id("message-1"), id("run")],
    );
    await owner.query(
      `INSERT INTO artifacts (id,"spaceId","botId","userId",name,"mimeType",size,hash,"storageKey","runId")
      SELECT $1||g,$2,$3,$4,'Dense attachment','text/plain',1,'invented','invented-'||g,$5 FROM generate_series(1,501) g`,
      [id("artifact-"), id("space"), id("bot"), id("M"), id("run")],
    );
    await owner.query(
      `INSERT INTO koala_chats_artifacts ("threadId","artifactId","messageId") SELECT $1,id,$2 FROM artifacts WHERE "spaceId"=$3`,
      [id("thread-1"), id("message-1"), id("space")],
    );
    await owner.query("ANALYZE");
    await app.query(
      "SELECT set_config('app.space_id',$1,false),set_config('app.user_id',$2,false)",
      [id("space"), id("T")],
    );
    expect(
      (await app.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user"))
        .rows[0],
    ).toEqual({ rolsuper: false, rolbypassrls: false });
    expect(
      Number(
        (await owner.query('SELECT count(*) FROM threads WHERE "spaceId"=$1', [id("space")]))
          .rows[0].count,
      ),
    ).toBe(2000);
    expect(
      Number(
        (
          await owner.query(
            'SELECT count(*) FROM messages m JOIN threads t ON t.id=m."threadId" WHERE t."spaceId"=$1',
            [id("space")],
          )
        ).rows[0].count,
      ),
    ).toBe(45000);
    expect(
      (
        await app.query("SELECT full_history FROM koala_chats_access_rows() WHERE thread_id=$1", [
          id("thread-1"),
        ])
      ).rows[0],
    ).toEqual({ full_history: false });
    await owner.query(
      "SELECT set_config('app.space_id',$1,false),set_config('app.user_id',$2,false)",
      [id("space"), id("T")],
    );
    const body = (
      await owner.query("SELECT prosrc FROM pg_proc WHERE proname='koala_chats_access_rows'")
    ).rows[0].prosrc as string;
    plans.access = (
      await owner.query(
        `EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${body.replaceAll("target_user", "NULL::text")}`,
      )
    ).rows[0]["QUERY PLAN"];
  }, 120_000);

  afterAll(async () => {
    const output = process.env.KOALA_CHATS_REPORT_DIR;
    if (output) {
      mkdirSync(output, { recursive: true });
      writeFileSync(join(output, "piani-densi.json"), JSON.stringify(plans, null, 2));
    }
    await app?.end();
    await owner?.end();
    await runtime?.prisma.$disconnect();
    await runtime?.pool.end();
    await database?.cleanup();
  });

  it("lists 1,000 owned conversations in one bounded transaction under 300 ms", async () => {
    const scope = { spaceId: id("space"), userId: id("M") };
    const start = performance.now();
    const result = await runAsTenant(scope, () =>
      createKoalaChatsService(runtime.prisma).list(scope),
    )
      .then((value) => ({ error: null, count: value.chats.filter((chat) => chat.owned).length }))
      .catch((error: { code?: string }) => ({ error: error.code ?? "unexpected", count: 0 }));
    const milliseconds = performance.now() - start;
    plans.list = { ...result, milliseconds };
    expect(result.error).toBeNull();
    expect(result.count).toBe(1000);
    expect(milliseconds).toBeLessThan(300);
  }, 30_000);

  it.each([
    [
      "events",
      'SELECT * FROM events WHERE "threadId"=$1 AND seq>9900 ORDER BY seq LIMIT 100',
      "thread-1",
      10,
      100,
    ],
    ["artifacts", 'SELECT * FROM artifacts WHERE "botId"=$1', "bot", 30, 501],
  ] as const)(
    "reads %s with partial history within its indexed budget",
    async (name, query, target, budget, count) => {
      const results = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await app.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${query}`, [
          id(target),
        ]);
        results.push(result.rows[0]["QUERY PLAN"][0]);
      }
      plans[name] = results;
      expect(results[2].Plan["Actual Rows"]).toBe(count);
      expect(results[2]["Execution Time"]).toBeLessThan(budget);
    },
  );
});
