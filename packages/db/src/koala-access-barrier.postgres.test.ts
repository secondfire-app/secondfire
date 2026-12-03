import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRepos } from "./bots/bot-repository.js";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";
import { organizationItemIn } from "./spaces/organization-items.js";
import { followThreadEvents } from "./threads/event-stream.js";

const enabled = Boolean(process.env.VERIFY_DATABASE && process.env.DATABASE_MIGRATION_URL);
// Tables, policies and dense rows live in a database of this suite, dropped at the end.
const isolated = enabled ? await createIsolatedKoalaDatabase() : null;
const suite = enabled ? describe : describe.skip;
suite("Koala hidden-agent database barrier", () => {
  const owner = new Client({ connectionString: isolated?.migrationUrl });
  const app = new Client({ connectionString: isolated?.runtimeUrl });
  const prefix = `barrier-${randomUUID()}`;
  const id = (name: string) => `${prefix}-${name}`;
  const protectedFixtures = [
    "bots",
    "threads",
    "messages",
    "events",
    "tasks",
    "runs",
    "artifacts",
    "routines",
    "steering_messages",
    "memory_documents",
    "memory_revisions",
    "koala_checks",
    "koala_check_results",
    "koala_memory_receipts",
    "koala_person_calls",
  ];
  const insert = (table: string, values: Record<string, unknown>) => {
    const entries = Object.entries(values);
    return owner.query(
      `INSERT INTO "${table}" (${entries.map(([name]) => `"${name}"`).join(",")}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(",")})`,
      entries.map(([, value]) => value),
    );
  };
  const asE = () =>
    app.query("SELECT set_config('app.space_id',$1,false),set_config('app.user_id',$2,false)", [
      id("space"),
      id("E"),
    ]);
  beforeAll(async () => {
    await owner.connect();
    await app.connect();
    await insert("user", {
      id: id("T"),
      name: "Titolare",
      email: `${id("T")}@example.test`,
      updatedAt: new Date(),
    });
    await insert("user", {
      id: id("E"),
      name: "Elena",
      email: `${id("E")}@example.test`,
      updatedAt: new Date(),
    });
    await insert("organization", {
      id: id("space"),
      name: "Azienda inventata",
      slug: id("space"),
      createdAt: new Date(),
    });
    await insert("spaces", {
      id: id("space"),
      organizationId: id("space"),
      name: "Azienda inventata",
    });
    for (const person of ["T", "E"]) {
      const role = person === "T" ? "owner" : "member";
      await insert("member", {
        id: id(`member-${person}`),
        organizationId: id("space"),
        userId: id(person),
        role,
        createdAt: new Date(),
      });
      await insert("space_members", {
        id: id(`sm-${person}`),
        organizationId: id("space"),
        spaceId: id("space"),
        userId: id(person),
        role,
        createdAt: new Date(),
      });
    }
    const scope = { spaceId: id("space"), botId: id("legal"), userId: id("E") };
    await insert("bots", {
      id: id("legal"),
      spaceId: id("space"),
      userId: id("T"),
      name: "Legale",
      color: "blue",
      updatedAt: new Date(),
    });
    await insert("bots", {
      id: id("open"),
      spaceId: id("space"),
      userId: id("T"),
      name: "Aperto",
      parentBotId: id("legal"),
      color: "blue",
      updatedAt: new Date(),
    });
    await insert("koala_access_grants", {
      id: id("open-grant"),
      spaceId: id("space"),
      botId: id("open"),
      recipient: "everyone",
      level: "full",
    });
    await insert("threads", { id: id("thread"), ...scope });
    await insert("threads", {
      id: id("open-thread"),
      spaceId: id("space"),
      botId: id("open"),
      userId: id("E"),
    });
    await insert("messages", {
      id: id("message"),
      threadId: id("thread"),
      seq: 1,
      role: "user",
      blocks: "[]",
    });
    await insert("events", {
      id: id("event"),
      spaceId: id("space"),
      botId: id("legal"),
      threadId: id("thread"),
      seq: 1,
      type: "message.created",
      payload: "{}",
    });
    await insert("tasks", {
      id: id("task"),
      ...scope,
      threadId: id("thread"),
      prompt: "Inventato",
      status: "completed",
      updatedAt: new Date(),
    });
    await insert("runs", {
      id: id("run"),
      ...scope,
      threadId: id("thread"),
      taskId: id("task"),
      status: "completed",
      trigger: "message",
      updatedAt: new Date(),
    });
    await insert("artifacts", {
      id: id("artifact"),
      ...scope,
      name: "Bozza",
      mimeType: "text/plain",
      size: 1,
      hash: "fixture",
      storageKey: "fixture",
    });
    await insert("routines", {
      id: id("routine"),
      ...scope,
      name: "Inventata",
      prompt: "Inventato",
      crons: [],
      updatedAt: new Date(),
    });
    await insert("steering_messages", {
      id: id("steering"),
      messageId: id("message"),
      botId: id("legal"),
      userId: id("E"),
    });
    await insert("memory_documents", {
      id: id("memory"),
      ...scope,
      scope: "bot",
      path: "MEMORY.md",
      content: "Inventato",
      updatedAt: new Date(),
    });
    await insert("memory_revisions", {
      id: id("revision"),
      documentId: id("memory"),
      revision: 1,
      content: "Inventato",
    });
    await insert("koala_checks", {
      id: id("check"),
      spaceId: id("space"),
      botId: id("legal"),
      situation: "Inventato",
      expectedRule: "Inventato",
    });
    await insert("koala_check_results", {
      id: id("result"),
      checkId: id("check"),
      spaceId: id("space"),
      botId: id("legal"),
      checkRevision: 1,
      status: "done",
      verdict: "passed",
    });
    await insert("koala_memory_receipts", {
      id: id("receipt"),
      ...scope,
      path: "MEMORY.md",
      toolName: "remember",
    });
    await insert("koala_person_calls", {
      spaceId: id("space"),
      threadId: id("thread"),
      userId: id("E"),
      messageId: id("message"),
    });
    await insert("chat_groups", {
      id: id("group"),
      spaceId: id("space"),
      userId: id("E"),
      name: "Gruppo",
      updatedAt: new Date(),
    });
    for (const bot of ["open", "legal"])
      await insert("chat_group_members", {
        id: id(`group-${bot}`),
        groupId: id("group"),
        botId: id(bot),
      });
    await insert("threads", {
      id: id("group-thread"),
      spaceId: id("space"),
      userId: id("E"),
      groupId: id("group"),
    });
    await insert("messages", {
      id: id("group-message"),
      threadId: id("group-thread"),
      seq: 1,
      role: "user",
      blocks: "[]",
    });
    const secret = id("server-secret");
    const server = id("company-server");
    await insert("secrets", {
      id: secret,
      organizationId: id("space"),
      kind: "mcp",
      ciphertext: "invented",
    });
    await insert("mcp_servers", {
      id: server,
      organizationId: id("space"),
      slug: "company",
      name: "Company",
      transport: "streamable_http",
      secretId: secret,
      updatedAt: new Date(),
    });
    await insert("koala_level_resources", { spaceId: id("space"), kind: "tool", resource: server });
    await insert("koala_level_grants", {
      spaceId: id("space"),
      kind: "tool",
      resource: server,
      recipient: "person",
      who: id("E"),
    });
    await asE();
  });
  afterAll(async () => {
    await owner.query("DELETE FROM organization WHERE id=$1", [id("space")]);
    await owner.query('DELETE FROM "user" WHERE id IN ($1,$2)', [id("T"), id("E")]);
    await app.end();
    await owner.end();
    await isolated?.drop();
  });
  it.each(protectedFixtures)(
    "has populated %s but returns zero hidden rows to the runtime role",
    async (table) => {
      const field = table === "koala_person_calls" ? "messageId" : "id";
      const pattern = `${prefix}-%`;
      const actual = await owner.query(`SELECT * FROM "${table}" WHERE "${field}" LIKE $1`, [
        pattern,
      ]);
      expect(actual.rowCount).toBeGreaterThan(0);
      const excluded = table === "bots" ? id("open") : table === "threads" ? id("open-thread") : "";
      const rows = await app.query(
        `SELECT * FROM "${table}" WHERE "${field}" LIKE $1 AND "${field}"<>$2`,
        [pattern, excluded],
      );
      expect(rows.rows).toEqual([]);
    },
  );
  it("hides an entire group and its chat when even one member agent is hidden", async () => {
    expect((await app.query("SELECT id FROM chat_groups WHERE id=$1", [id("group")])).rows).toEqual(
      [],
    );
    expect(
      (await app.query('SELECT id FROM chat_group_members WHERE "groupId"=$1', [id("group")])).rows,
    ).toEqual([]);
    expect(
      (await app.query('SELECT id FROM messages WHERE "threadId"=$1', [id("group-thread")])).rows,
    ).toEqual([]);
  });
  it("permits neutral group events only while every member agent remains visible", async () => {
    await insert("events", {
      id: id("neutral-event"),
      spaceId: id("space"),
      threadId: id("group-thread"),
      botId: id("group-thread"),
      seq: 99,
      type: "thread.message.created",
      payload: {},
    });
    try {
      expect(
        (await app.query("SELECT id FROM events WHERE id=$1", [id("neutral-event")])).rows,
      ).toEqual([]);
      await insert("koala_access_grants", {
        id: id("neutral-grant"),
        spaceId: id("space"),
        botId: id("legal"),
        recipient: "user",
        userId: id("E"),
        level: "full",
      });
      expect(
        (await app.query("SELECT id FROM events WHERE id=$1", [id("neutral-event")])).rows,
      ).toEqual([{ id: id("neutral-event") }]);
      await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [id("neutral-grant")]);
      expect(
        (await app.query("SELECT id FROM events WHERE id=$1", [id("neutral-event")])).rows,
      ).toEqual([]);
    } finally {
      await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [id("neutral-grant")]);
      await owner.query("DELETE FROM events WHERE id=$1", [id("neutral-event")]);
    }
  });
  it("filters agent lists and details even inside a named system bypass", async () => {
    const runtime = createDb(isolated?.runtimeUrl as string, { encryptContent: false });
    const actor = {
      spaceId: id("space"),
      userId: id("E"),
      email: "elena@example.test",
      isDeploymentOwner: false,
    };
    try {
      await runAsSystem("Koala access visibility test", async () => {
        const repos = createRepos(runtime.prisma);
        expect((await repos.listBots(actor)).map((bot) => bot.id)).toEqual([id("open")]);
        expect((await repos.listBots(actor))[0]?.parentBotId).toBeNull();
        expect((await repos.getBot(actor, id("open"))).parentBotId).toBeNull();
        expect(
          (await repos.listSpaceBotsForSpaces([actor.spaceId], actor.userId)).map((bot) => bot.id),
        ).toEqual([id("open")]);
        await expect(repos.getBot(actor, id("legal"))).rejects.toMatchObject({
          name: "IsolationError",
          message: "Resource not found",
        });
      });
    } finally {
      await runtime.prisma.$disconnect();
      await runtime.pool.end();
    }
  });
  it("refuses forged messages to a hidden agent", async () => {
    await expect(
      app.query(
        `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,99,'user','[]')`,
        [id("forged"), id("thread")],
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
  it("hides connections of hidden local agents while preserving an approved external peer", async () => {
    for (const local of ["legal", "open"])
      await insert("agent_connections", {
        id: id(`connection-${local}`),
        requesterBotId: id(local),
        targetBotId: id("external-peer"),
        status: "approved",
        updatedAt: new Date(),
      });
    try {
      expect(
        (await app.query("SELECT id FROM agent_connections WHERE id LIKE $1", [`${prefix}-%`]))
          .rows,
      ).toEqual([{ id: id("connection-open") }]);
    } finally {
      await owner.query("DELETE FROM agent_connections WHERE id LIKE $1", [`${prefix}-%`]);
    }
  });
  it("opens and closes existing data as access changes", async () => {
    await insert("koala_access_grants", {
      id: id("legal-grant"),
      spaceId: id("space"),
      botId: id("legal"),
      recipient: "user",
      userId: id("E"),
      level: "full",
    });
    expect((await app.query("SELECT id FROM messages WHERE id=$1", [id("message")])).rowCount).toBe(
      1,
    );
    expect(
      (await app.query("SELECT id FROM chat_groups WHERE id=$1", [id("group")])).rowCount,
    ).toBe(1);
    await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [id("legal-grant")]);
    expect((await app.query("SELECT id FROM messages WHERE id=$1", [id("message")])).rowCount).toBe(
      0,
    );
  });
  it.each(["personal grant", "team member", "team", "company administrator"])(
    "closes a waiting chat stream immediately after revoking its %s",
    async (source) => {
      const runtime = createDb(isolated?.runtimeUrl as string, { encryptContent: false });
      const listener = new Client({ connectionString: isolated?.runtimeUrl });
      const callbacks = new Map<string, () => void>();
      const controller = new AbortController();
      const scope = { spaceId: id("space"), userId: id("E") };
      const team = { id: id("stream-team"), spaceId: scope.spaceId, name: "Stream" };
      const grant = {
        id: id("stream-grant"),
        spaceId: scope.spaceId,
        botId: id("legal"),
        level: "full",
      };
      let revoke: () => Promise<unknown>;
      if (source === "personal grant") {
        await insert("koala_access_grants", { ...grant, recipient: "user", userId: scope.userId });
        revoke = () => owner.query("DELETE FROM koala_access_grants WHERE id=$1", [grant.id]);
      } else if (source === "company administrator") {
        await insert("koala_company_admins", scope);
        revoke = () =>
          owner.query('DELETE FROM koala_company_admins WHERE "spaceId"=$1 AND "userId"=$2', [
            scope.spaceId,
            scope.userId,
          ]);
      } else {
        await insert("koala_access_teams", team);
        await insert("koala_access_team_members", { ...scope, teamId: team.id });
        await insert("koala_access_grants", { ...grant, recipient: "team", teamId: team.id });
        revoke =
          source === "team"
            ? () => owner.query("DELETE FROM koala_access_teams WHERE id=$1", [team.id])
            : () =>
                owner.query('DELETE FROM koala_access_team_members WHERE "teamId"=$1', [team.id]);
      }
      await listener.connect();
      await listener.query("LISTEN rakazo_events");
      listener.on("notification", (event) => {
        const envelope = JSON.parse(event.payload ?? "{}");
        callbacks.get(envelope.topic)?.();
      });
      const stream = followThreadEvents(
        runtime.prisma,
        id("thread"),
        0,
        {
          describe: () => ({
            id: "test",
            contractVersion: "1",
            adapterVersion: "1",
            capabilities: { distributed: true, push: true },
          }),
          publish: async () => {},
          subscribe: async (topic, callback) => {
            callbacks.set(topic, () => callback(""));
            return async () => {
              callbacks.delete(topic);
            };
          },
          close: async () => {},
        },
        controller.signal,
      );
      try {
        const first = await runAsTenant(scope, () => stream.next());
        expect(first.done).toBe(false);
        const pending = runAsTenant(scope, () => stream.next());
        const stopped = expect(pending).rejects.toMatchObject({
          name: "IsolationError",
          message: "Resource not found",
        });
        await revoke();
        await Promise.race([
          stopped,
          new Promise((_, reject) => {
            const timer = setTimeout(
              () => reject(new Error("Chat did not close within 2 seconds")),
              2_000,
            );
            void stopped.then(
              () => clearTimeout(timer),
              () => clearTimeout(timer),
            );
          }),
        ]);
      } finally {
        controller.abort();
        await stream.return(undefined);
        await listener.end();
        await runtime.prisma.$disconnect();
        await runtime.pool.end();
        await owner.query("DELETE FROM koala_access_teams WHERE id=$1", [team.id]);
        await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [grant.id]);
        await owner.query('DELETE FROM koala_company_admins WHERE "spaceId"=$1 AND "userId"=$2', [
          scope.spaceId,
          scope.userId,
        ]);
      }
    },
  );
  it("allows the owner to create a new hidden agent and its thread in a tenant transaction", async () => {
    await app.query("SELECT set_config('app.user_id',$1,false)", [id("T")]);
    try {
      await app.query("BEGIN");
      await app.query(
        `INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,'Nuovo','blue',now()) RETURNING id`,
        [id("created"), id("space"), id("T")],
      );
      await app.query(
        `INSERT INTO threads (id,"spaceId","userId","botId") VALUES ($1,$2,$3,$4) RETURNING id`,
        [id("created-thread"), id("space"), id("T"), id("created")],
      );
      await app.query("COMMIT");
      await asE();
      expect((await app.query("SELECT id FROM bots WHERE id=$1", [id("created")])).rowCount).toBe(
        0,
      );
    } finally {
      await app.query("ROLLBACK");
      await asE();
      await owner.query("DELETE FROM bots WHERE id=$1", [id("created")]);
    }
  });
  it("allows a member to create a group containing only visible agents", async () => {
    try {
      await app.query(
        `INSERT INTO chat_groups (id,"spaceId","userId",name,"updatedAt") VALUES ($1,$2,$3,'Nuovo gruppo',now()) RETURNING id`,
        [id("created-group"), id("space"), id("E")],
      );
      await app.query(`INSERT INTO chat_group_members (id,"groupId","botId") VALUES ($1,$2,$3)`, [
        id("created-group-member"),
        id("created-group"),
        id("open"),
      ]);
      await app.query(
        `INSERT INTO threads (id,"spaceId","userId","groupId") VALUES ($1,$2,$3,$4)`,
        [id("created-group-thread"), id("space"), id("E"), id("created-group")],
      );
    } finally {
      await owner.query("DELETE FROM chat_groups WHERE id=$1", [id("created-group")]);
    }
  });
  it("lets a granted member read an organization credential but refuses all tenant writes", async () => {
    const secret = id("server-secret");
    expect((await app.query("SELECT ciphertext FROM secrets WHERE id=$1", [secret])).rows).toEqual([
      { ciphertext: "invented" },
    ]);
    // Roll back even if a regression permits the write, so all three checks see the same row.
    await app.query("BEGIN");
    try {
      await expect(
        app.query(
          `INSERT INTO secrets (id,"organizationId",kind,ciphertext) VALUES ($1,$2,'mcp','invented')`,
          [id("unapproved-secret"), id("space")],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await app.query("ROLLBACK");
    }
    await app.query("BEGIN");
    try {
      expect(
        (await app.query("UPDATE secrets SET ciphertext='changed' WHERE id=$1", [secret])).rowCount,
      ).toBe(0);
      expect((await app.query("DELETE FROM secrets WHERE id=$1", [secret])).rowCount).toBe(0);
    } finally {
      await app.query("ROLLBACK");
    }
  });

  it.each(["company guest,admin", "office guest,admin", "missing office", "deleting office"])(
    "excludes %s from organization items in SQL and the Prisma scope",
    async (scenario) => {
      const org = id("space");
      const actor = { spaceId: org, userId: id("E") };
      const runtime = createDb(isolated!.runtimeUrl);
      await owner.query("UPDATE member SET role='admin' WHERE id=$1", [id("member-E")]);
      expect((await app.query("SELECT app_organization_item($1) AS ok", [org])).rows).toEqual([
        { ok: true },
      ]);
      try {
        if (scenario === "company guest,admin")
          await owner.query("UPDATE member SET role='guest,admin' WHERE id=$1", [id("member-E")]);
        if (scenario === "office guest,admin")
          await owner.query("UPDATE space_members SET role='guest,admin' WHERE id=$1", [
            id("sm-E"),
          ]);
        if (scenario === "missing office") {
          // A different office of the same organization has no membership for this actor.
          const spaceId = id("unjoined-office");
          await insert("spaces", { id: spaceId, organizationId: org, name: "Unjoined" });
          actor.spaceId = spaceId;
          await app.query("SELECT set_config('app.space_id',$1,false)", [spaceId]);
        }
        if (scenario === "deleting office")
          await owner.query('UPDATE spaces SET "deletingAt"=now() WHERE id=$1', [org]);
        expect((await app.query("SELECT app_organization_item($1) AS ok", [org])).rows).toEqual([
          { ok: false },
        ]);
        const found = await runAsSystem("exercise the Prisma filter independently of RLS", () =>
          runtime.prisma.secret.findFirst({
            where: { id: id("server-secret"), ...organizationItemIn(actor) },
          }),
        );
        expect(found).toBeNull();
      } finally {
        await asE();
        await owner.query("UPDATE member SET role='member' WHERE id=$1", [id("member-E")]);
        await owner.query("UPDATE space_members SET role='member' WHERE id=$1", [id("sm-E")]);
        await owner.query('UPDATE spaces SET "deletingAt"=NULL WHERE id=$1', [org]);
        await runtime.prisma.$disconnect();
        await runtime.pool.end();
      }
    },
  );

  it("covers every direct bot/thread reference with a restrictive policy", async () => {
    const result = await owner.query(`SELECT DISTINCT c.table_name FROM information_schema.columns c
      WHERE c.table_schema='public' AND c.column_name IN ('botId','threadId','helperBotId')
      AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.table_name AND p.policyname='koala_access_visibility' AND p.permissive='RESTRICTIVE')`);
    expect(result.rows).toEqual([]);
    const fn = await owner.query(
      `SELECT prosecdef,provolatile,proconfig FROM pg_proc WHERE oid='koala_can_see_bot(text)'::regprocedure`,
    );
    expect(fn.rows[0]).toMatchObject({ prosecdef: true, provolatile: "s" });
    expect(fn.rows[0].proconfig.join(" ")).toContain("search_path=pg_catalog, public, pg_temp");
  });
  it("allows every restrictive barrier bypass only through the signed key helper", async () => {
    const policies = await owner.query(
      `SELECT tablename,permissive,qual,with_check FROM pg_policies WHERE schemaname='public' AND policyname IN ('koala_access_visibility','koala_access_notices_own','koala_access_manager_update','koala_access_manager_delete')`,
    );
    expect(policies.rows.length).toBeGreaterThan(40);
    for (const policy of policies.rows) {
      expect(policy.permissive).toBe("RESTRICTIVE");
      for (const predicate of [policy.qual, policy.with_check].filter(Boolean)) {
        if (
          [
            "koala_use_file_cleanup",
            "koala_use_file_writes",
            "koala_use_wake_origins",
            "koala_chat_guest_reviews",
          ].includes(policy.tablename)
        ) {
          // Internal lifecycle and historical invitation review tables allow only the signed service.
          expect(predicate).toBe("( SELECT app_rls_bypass() AS app_rls_bypass)");
        } else if (policy.tablename === "koala_installation_proposals") {
          expect(predicate).toBe(
            '(( SELECT app_rls_bypass() AS app_rls_bypass) AND koala_installation_subject("spaceId", "userId", "botId", "runId"))',
          );
        } else {
          expect(predicate).toMatch(/^\(\( SELECT app_rls_bypass\(\) AS app_rls_bypass\) OR /);
        }
        expect(predicate.match(/rls_/g)).toHaveLength(2);
        expect(predicate).not.toContain("app.rls_bypass");
      }
    }
  });
  it("rejects agent edits when the company role is null even on an owner connection", async () => {
    await owner.query("BEGIN");
    try {
      await owner.query(
        "SELECT set_config('app.space_id',$1,true),set_config('app.user_id',$2,true),set_config('app.rls_bypass','off',true)",
        [id("space"), id("absent-person")],
      );
      expect(
        (await owner.query("SELECT koala_company_role($1) AS role", [id("space")])).rows[0].role,
      ).toBeNull();
      await expect(
        owner.query("UPDATE bots SET name='Unauthorized invented edit' WHERE id=$1", [id("legal")]),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await owner.query("ROLLBACK");
    }
  });
  it("records real plans for 5,000 messages and 200 agents with 50 teams", async () => {
    await owner.query("DELETE FROM messages WHERE id=$1", [id("forged")]);
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks)
      SELECT $1||'-bulk-'||n,$2,n+1,'user','[]'::jsonb FROM generate_series(1,4999) n`,
      [prefix, id("thread")],
    );
    await owner.query(
      `INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
      SELECT $1||'-bulk-bot-'||n,$2,$3,'Inventato','blue',now() FROM generate_series(1,198) n`,
      [prefix, id("space"), id("T")],
    );
    await owner.query(
      `INSERT INTO koala_access_teams (id,"spaceId",name)
      SELECT $1||'-bulk-team-'||n,$2,'Team '||n FROM generate_series(1,50) n`,
      [prefix, id("space")],
    );
    await owner.query(
      `INSERT INTO koala_access_team_members ("spaceId","teamId","userId")
       SELECT "spaceId",id,$2 FROM koala_access_teams WHERE "spaceId"=$1`,
      [id("space"), id("E")],
    );
    await owner.query(
      `INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"teamId",level,"ownBoundaries")
       SELECT b.id||'-grant-'||n,b."spaceId",b.id,'team',$2||'-bulk-team-'||n,
         CASE WHEN n%3=0 THEN 'hidden' WHEN n%3=1 THEN 'limited' ELSE 'full' END,
         CASE WHEN n%3=1 THEN '{"mode":"respond","email":false,"files":false,"computer":false,"instructions":false,"memory":false,"activity":true}'::jsonb ELSE NULL END
       FROM bots b CROSS JOIN generate_series(1,50) n WHERE b."spaceId"=$1`,
      [id("space"), prefix],
    );
    await owner.query(
      "ANALYZE messages; ANALYZE bots; ANALYZE koala_access_teams; ANALYZE koala_access_team_members; ANALYZE koala_access_grants",
    );
    const messagesSql =
      'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM messages WHERE "threadId"=$1 ORDER BY seq';
    const botsSql = 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM bots WHERE "spaceId"=$1';
    const appRole = String((await app.query("SELECT current_user AS role")).rows[0].role);
    let before: { messages: unknown[]; bots: unknown[] } | undefined;
    await owner.query("BEGIN");
    try {
      // Rollback restores these fork-only policies; upstream policies stay active throughout.
      for (const table of ["messages", "threads", "bots"])
        await owner.query(`DROP POLICY koala_access_visibility ON ${table}`);
      await owner.query(
        "SELECT set_config('app.space_id',$1,true),set_config('app.user_id',$2,true)",
        [id("space"), id("E")],
      );
      await owner.query(`SET LOCAL ROLE "${appRole.replaceAll('"', '""')}"`);
      before = {
        messages: (await owner.query(messagesSql, [id("thread")])).rows,
        bots: (await owner.query(botsSql, [id("space")])).rows,
      };
    } finally {
      await owner.query("ROLLBACK");
    }
    const messages = await app.query(messagesSql, [id("thread")]);
    const bots = await app.query(botsSql, [id("space")]);
    const grants = await owner.query(
      'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM koala_access_grants WHERE "spaceId"=$1 AND "botId"=$2',
      [id("space"), id("legal")],
    );
    const directory = process.env.KOALA_ACCESS_REPORT_DIR;
    if (directory) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(
        join(directory, `plans-${process.env.KOALA_ACCESS_PLAN_PHASE ?? "current"}.json`),
        JSON.stringify(
          { before, messages: messages.rows, bots: bots.rows, grantLookup: grants.rows },
          null,
          2,
        ),
      );
    }
    expect(messages.rows[0]["QUERY PLAN"][0]["Execution Time"]).toBeLessThan(50);
    expect(bots.rows[0]["QUERY PLAN"][0]["Execution Time"]).toBeLessThan(10);
    expect(messages.rows[0]["QUERY PLAN"][0].Plan["Actual Rows"]).toBe(5000);
    expect(bots.rows[0]["QUERY PLAN"][0].Plan["Actual Rows"]).toBe(200);
    expect(grants.rows[0]["QUERY PLAN"][0].Plan["Node Type"]).not.toBe("Seq Scan");
  });
});
