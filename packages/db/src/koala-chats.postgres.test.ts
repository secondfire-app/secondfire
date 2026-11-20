import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client, escapeIdentifier } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "./database/client.js";
import { runAsSystem, runAsTenant } from "./database/row-security.js";
import { ciphertextKeyId, decryptText, encryptText } from "./encryption/content-crypto.js";
import { LocalKeyProvider } from "./encryption/content-keys.js";
import { contentEncryptionStatus, migrateContent } from "./encryption/content-migration.js";
import { exportContent } from "./history/content-export.js";
import { searchHistory } from "./history/history-retrieval.js";
import { koalaVisibleThreadRecipients } from "./koala-access-visibility.js";
import { createKoalaChatsTestDatabase } from "./koala-chats.test-support.js";
import { koalaAssertChatCoverage } from "./koala-chats-coverage.js";
import {
  koalaAssertRunChat,
  koalaRequireChatCallReaders,
  koalaRequireWritableThread,
} from "./koala-chats-guards.js";
import { koalaRecordChatFeatures } from "./koala-chats-provenance.js";
import { koalaChatMemoryReceipts } from "./koala-chats-receipts.js";
import { seedKoalaChatReferenceRows } from "./koala-chats-reference-fixtures.test-support.js";
import { createKoalaChatsService } from "./koala-chats-service.js";
import { koalaArchiveChatThreads, koalaLoadChatSummaries } from "./koala-chats-summaries.js";
import { acceptSpaceInvite, createSpaceInvite } from "./spaces/space-members.js";
import { followThreadEvents } from "./threads/event-stream.js";
import { clearThread, sendUserMessage } from "./threads/events.js";
import { createThreadMessage } from "./threads/messages.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala personal chats with the restricted PostgreSQL role", () => {
  let database: Awaited<ReturnType<typeof createKoalaChatsTestDatabase>> | undefined;
  let owner: Client;
  let app: Client;
  let runtime: ReturnType<typeof createDb>;
  const prefix = `chats-${randomUUID()}`;
  const id = (value: string) => `${prefix}-${value}`;
  const boundaries = {
    mode: "respond",
    email: false,
    files: false,
    computer: false,
    instructions: false,
    memory: false,
    activity: true,
  };
  const asPerson = (person: string) =>
    app.query("SELECT set_config('app.space_id',$1,false),set_config('app.user_id',$2,false)", [
      id(person === "X" ? "other" : "space"),
      id(person),
    ]);
  const readable = async (person: string, thread = "private") => {
    await asPerson(person);
    return (await app.query("SELECT koala_can_read_thread($1) AS allowed", [id(thread)])).rows[0]
      .allowed;
  };
  const share = (recipient: "user" | "team", target: string) =>
    owner.query(
      `INSERT INTO koala_chats_shares
      (id,"spaceId","threadId",recipient,"teamId","userId") VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id(`share-${target}`),
        id("space"),
        id("private"),
        recipient,
        recipient === "team" ? id(target) : null,
        recipient === "user" ? id(target) : null,
      ],
    );
  const policy = (value: "nobody" | "owner" | "owner_and_admins") =>
    owner.query(
      `INSERT INTO koala_access_privacy_history
      (id,"spaceId",policy,"changedByUserId","changedByName") VALUES ($1,$2,$3,$4,'Owner')`,
      [randomUUID(), id("space"), value, id("T")],
    );
  const messageIds = async (person: string) => {
    await asPerson(person);
    return (
      await app.query('SELECT id FROM messages WHERE "threadId"=$1 ORDER BY seq', [id("private")])
    ).rows.map((row) => row.id);
  };

  beforeAll(async () => {
    database = await createKoalaChatsTestDatabase();
    owner = new Client({ connectionString: database.migrationUrl });
    app = new Client({ connectionString: database.runtimeUrl });
    runtime = createDb(database.runtimeUrl, { encryptContent: false });
    await owner.connect();
    await app.connect();
    const role = await app.query(
      "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user",
    );
    expect(role.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  }, 120_000);

  beforeEach(async () => {
    await owner.query("DELETE FROM organization WHERE id=ANY($1::text[])", [
      [id("space"), id("other")],
    ]);
    await owner.query('DELETE FROM "user" WHERE id LIKE $1', [`${prefix}-%`]);
    for (const person of ["T", "A", "M", "L", "C", "H", "X", "K", "G"]) {
      await owner.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$2,$3,now())', [
        id(person),
        person,
        `${id(person)}@example.test`,
      ]);
    }
    for (const company of ["space", "other"]) {
      await owner.query(
        'INSERT INTO organization (id,name,slug,"createdAt") VALUES ($1,$1,$1,now())',
        [id(company)],
      );
      await owner.query('INSERT INTO spaces (id,"organizationId",name) VALUES ($1,$1,$1)', [
        id(company),
      ]);
    }
    for (const person of ["T", "A", "M", "L", "C", "H", "X"]) {
      const company = id(person === "X" ? "other" : "space");
      const role = person === "T" ? "owner" : "member";
      await owner.query(
        'INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES ($1,$2,$3,$4,now())',
        [id(`member-${person}`), company, id(person), role],
      );
      await owner.query(
        `INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt")
        VALUES ($1,$2,$2,$3,$4,now())`,
        [id(`space-member-${person}`), company, id(person), role],
      );
    }
    await owner.query('INSERT INTO koala_company_admins ("spaceId","userId") VALUES ($1,$2)', [
      id("space"),
      id("A"),
    ]);
    await owner.query('INSERT INTO koala_consultant_accounts ("userId") VALUES ($1)', [id("K")]);
    await owner.query(
      'INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId") VALUES ($1,$2,$3,$4)',
      [id("consultant"), id("space"), id("K"), id("T")],
    );
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Legal\',\'blue\',now())',
      [id("legal"), id("space"), id("T")],
    );
    await owner.query(
      "INSERT INTO koala_access_teams (id,\"spaceId\",name) VALUES ($1,$2,'Sales')",
      [id("sales"), id("space")],
    );
    for (const person of ["C", "H"]) {
      await owner.query(
        'INSERT INTO koala_access_team_members ("spaceId","teamId","userId") VALUES ($1,$2,$3)',
        [id("space"), id("sales"), id(person)],
      );
    }
    for (const [recipient, target, level] of [
      ["user", "M", "full"],
      ["user", "L", "limited"],
      ["user", "H", "hidden"],
      ["team", "sales", "limited"],
    ]) {
      await owner.query(
        `INSERT INTO koala_access_grants
        (id,"spaceId","botId",recipient,"teamId","userId",level,"ownBoundaries")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          id(`grant-${target}`),
          id("space"),
          id("legal"),
          recipient,
          recipient === "team" ? id(target!) : null,
          recipient === "user" ? id(target!) : null,
          level,
          level === "limited" ? JSON.stringify(boundaries) : null,
        ],
      );
    }
    await owner.query('INSERT INTO threads (id,"spaceId","botId","userId") VALUES ($1,$2,$3,$4)', [
      id("primary"),
      id("space"),
      id("legal"),
      id("T"),
    ]);
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id("private"), id("space"), id("legal"), id("M")],
    );
    await owner.query(
      `INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title)
      VALUES ($1,$2,$3,$4,'M','personal','Private example')`,
      [id("private"), id("space"), id("legal"), id("M")],
    );
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"botId","createdAt")
      VALUES ($1,$2,1,'bot','[{"kind":"text","text":"Before widening"}]',$3,now()-interval '1 hour')`,
      [id("old-message"), id("private"), id("legal")],
    );
    await owner.query(
      `INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt")
      VALUES ($1,$2,$3,$4,$5,'Private request','completed',now())`,
      [id("task"), id("space"), id("legal"), id("private"), id("M")],
    );
    await owner.query(
      `INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId",status,trigger,"updatedAt")
      VALUES ($1,$2,$3,$4,$5,$6,'completed','user',now())`,
      [id("run"), id("space"), id("legal"), id("private"), id("M"), id("task")],
    );
    await owner.query(
      `INSERT INTO events (id,"spaceId","botId","threadId",seq,type,payload,"runId")
      VALUES ($1,$2,$3,$4,1,'thread.message.created','{}',$5)`,
      [id("event"), id("space"), id("legal"), id("private"), id("run")],
    );
    await owner.query(
      `INSERT INTO artifacts (id,"spaceId","botId","userId",name,"mimeType",size,hash,"storageKey")
      VALUES ($1,$2,$3,$4,'Private attachment','text/plain',1,'fake','fake')`,
      [id("artifact"), id("space"), id("legal"), id("M")],
    );
    await owner.query(
      'INSERT INTO koala_chats_artifacts ("artifactId","threadId","messageId") VALUES ($1,$2,$3)',
      [id("artifact"), id("private"), id("old-message")],
    );
    await owner.query(
      'INSERT INTO steering_messages (id,"messageId","botId","userId","runId") VALUES ($1,$2,$3,$4,$5)',
      [id("steering"), id("old-message"), id("legal"), id("M"), id("run")],
    );
    await owner.query(
      'INSERT INTO thread_reads ("threadId","spaceId","userId",unread) VALUES ($1,$2,$3,true)',
      [id("private"), id("space"), id("L")],
    );
  });

  afterAll(async () => {
    await app?.end();
    await owner?.end();
    await runtime?.prisma.$disconnect();
    await runtime?.pool.end();
    await database?.cleanup();
  });

  it("keeps a deleted message's nonce usable only inside its authorized chat", async () => {
    const nonce = id("retained-delivery");
    // Retention deliberately keeps this identifier after the message itself is gone.
    await owner.query(
      `INSERT INTO pruned_message_nonces ("threadId","clientNonce","messageId",seq)
       VALUES ($1,$2,$3,7)`,
      [id("private"), nonce, id("deleted-message")],
    );
    await asPerson("M");
    expect(
      (
        await app.query('SELECT "messageId" FROM pruned_message_nonces WHERE "threadId"=$1', [
          id("private"),
        ])
      ).rows,
    ).toEqual([{ messageId: id("deleted-message") }]);
    const replay = await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
      sendUserMessage(runtime.prisma, {
        spaceId: id("space"),
        threadId: id("private"),
        botId: id("legal"),
        userId: id("M"),
        blocks: [{ kind: "text", text: "Invented repeated delivery" }],
        prompt: "Invented repeated delivery",
        trigger: "user",
        clientNonce: nonce,
      }),
    );
    expect(replay).toMatchObject({ messageId: id("deleted-message"), pruned: true, runId: null });
    for (const person of ["L", "H", "X", "K"]) {
      await asPerson(person);
      expect(
        (
          await app.query('SELECT * FROM pruned_message_nonces WHERE "threadId"=$1', [
            id("private"),
          ])
        ).rows,
      ).toEqual([]);
      expect(
        (await app.query('DELETE FROM pruned_message_nonces WHERE "threadId"=$1', [id("private")]))
          .rowCount,
      ).toBe(0);
      await expect(
        app.query(
          `INSERT INTO pruned_message_nonces ("threadId","clientNonce","messageId",seq) VALUES ($1,$2,$3,8)`,
          [id("private"), id(`forged-${person}`), id("forged-message")],
        ),
      ).rejects.toThrow(/row-level security/);
    }
  });

  it("gives an invited guest only the same agent and private-chat visibility as a member with the same grant", async () => {
    await runAsSystem("accept the space invitation for the guest fixture", async () => {
      const { token, email } = await createSpaceInvite(runtime.prisma, {
        spaceId: id("space"),
        userId: id("T"),
        email: {
          address: `${id("G")}@example.test`,
          sendsEmail: false,
          recipientKey: () => "fixture-address",
        },
      });
      expect(email).toBeUndefined();
      await expect(
        acceptSpaceInvite(runtime.prisma, { token, userId: id("G") }),
      ).resolves.toMatchObject({ joined: true });
    });
    const visibleAgents = async (person: string) => {
      await asPerson(person);
      return (
        await app.query('SELECT id FROM bots WHERE "spaceId" = $1 ORDER BY id', [id("space")])
      ).rows.map((row) => row.id);
    };
    expect(await visibleAgents("G")).toEqual([]);
    await owner.query(
      `INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries")
      SELECT $1,"spaceId","botId",recipient,$2,level,"ownBoundaries" FROM koala_access_grants WHERE id=$3`,
      [randomUUID(), id("G"), id("grant-L")],
    );
    expect(await visibleAgents("G")).toEqual([id("legal")]);
    expect(await visibleAgents("G")).toEqual(await visibleAgents("L"));
    expect(await readable("G")).toBe(false);
    expect(await messageIds("G")).toEqual(await messageIds("L"));
    expect(await messageIds("G")).toEqual([]);
  });

  describe("independent review", () => {
    it("keeps the newest-message boundary correct after changing and deleting the last visible message", async () => {
      await policy("owner");
      expect(await readable("T")).toBe(false);
      await owner.query(
        `UPDATE messages SET "createdAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE id=$1`,
        [id("old-message")],
      );
      expect(await readable("T")).toBe(true);
      await owner.query("DELETE FROM messages WHERE id=$1", [id("old-message")]);
      expect(await readable("T")).toBe(false);
      const listed = await call("T", (service, scope) => service.list(scope));
      expect(listed.chats.some((chat) => chat.threadId === id("private"))).toBe(false);
    });

    it("refuses startup when an attachment write policy is missing", async () => {
      const prior = (
        await owner.query(`SELECT pg_get_expr(polqual,polrelid) AS predicate FROM pg_policy
        WHERE polrelid='artifacts'::regclass AND polname='koala_chats_delete'`)
      ).rows[0];
      await owner.query("DROP POLICY IF EXISTS koala_chats_delete ON artifacts");
      try {
        const refused = await runAsSystem("verify startup write-policy coverage", () =>
          koalaAssertChatCoverage(runtime.prisma),
        ).then(
          () => false,
          () => true,
        );
        expect(refused).toBe(true);
      } finally {
        if (prior)
          await owner.query(
            `CREATE POLICY koala_chats_delete ON artifacts AS RESTRICTIVE FOR DELETE USING (${prior.predicate})`,
          );
      }
    });

    it.each(["media", "purchase", "cloud_agent", "call_end", "skill"])(
      "allows %s work with the same authenticated task actor and personal chat",
      async (trigger) => {
        await owner.query("UPDATE runs SET trigger=$2 WHERE id=$1", [id("run"), trigger]);
        const allowed = await runAsSystem("verify continuation from its stored task actor", () =>
          koalaAssertRunChat(runtime.prisma, {
            id: id("run"),
            threadId: id("private"),
            userId: id("M"),
            spaceId: id("space"),
          }),
        ).then(
          () => true,
          () => false,
        );
        expect(allowed).toBe(true);
        await owner.query('UPDATE tasks SET "userId"=$2 WHERE id=$1', [id("task"), id("L")]);
        await expect(
          runAsSystem("reject a continuation borrowing another person's task", () =>
            koalaAssertRunChat(runtime.prisma, {
              id: id("run"),
              threadId: id("private"),
              userId: id("M"),
              spaceId: id("space"),
            }),
          ),
        ).rejects.toMatchObject({ name: "IsolationError" });
      },
    );

    it("accepts reaction turns whose source is the reacting person's own new message", async () => {
      await owner.query(
        `INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId") VALUES ($1,$2,2,'user','[]',$3)`,
        [id("reaction"), id("private"), id("M")],
      );
      await owner.query("UPDATE runs SET trigger='reaction',\"sourceMessageId\"=$2 WHERE id=$1", [
        id("run"),
        id("reaction"),
      ]);
      await expect(
        runAsSystem("verify actual reaction source attribution", () =>
          koalaAssertRunChat(runtime.prisma, {
            id: id("run"),
            threadId: id("private"),
            userId: id("M"),
            spaceId: id("space"),
          }),
        ),
      ).resolves.toBeUndefined();
    });

    it("repairs invalid indexes left by an interrupted concurrent build on migration replay", async () => {
      const indexes = [
        "threads_primaryBotId_key",
        "koala_chats_primary_bot_key",
        "threads_botId_idx",
      ];
      await owner.query(
        `UPDATE pg_index SET indisvalid=false WHERE indexrelid IN (
        SELECT oid FROM pg_class WHERE relname=ANY($1::text[]))`,
        [indexes],
      );
      const root = new URL("../prisma/migrations/", import.meta.url);
      for (const name of readdirSync(root)
        .filter((name) => name.includes("_koala_chats_"))
        .sort()) {
        await owner.query(readFileSync(new URL(`${name}/migration.sql`, root), "utf8"));
      }
      const result = await owner.query(
        `SELECT bool_and(i.indisvalid) AS valid FROM pg_index i
        JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relname=ANY($1::text[])`,
        [indexes],
      );
      try {
        expect(result.rows[0]).toEqual({ valid: true });
      } finally {
        // Keep subsequent independent cases representative even when the regression is still red.
        for (const index of indexes) await owner.query(`REINDEX INDEX ${escapeIdentifier(index)}`);
      }
    });

    it("keeps every primary shared with the company without relaxing activity access", async () => {
      const shares = await owner.query(
        `SELECT recipient FROM koala_chats_shares WHERE "threadId"=$1`,
        [id("primary")],
      );
      expect(shares.rows).toEqual([{ recipient: "everyone" }]);
      await owner.query('UPDATE koala_access_grants SET "ownBoundaries"=$2 WHERE id=$1', [
        id("grant-L"),
        JSON.stringify({ ...boundaries, activity: false }),
      ]);
      expect(await readable("L", "primary")).toBe(false);
      expect(await readable("M", "primary")).toBe(true);
    });

    it("refuses sharing changes and renames on a migrated activity conversation", async () => {
      await owner.query('UPDATE koala_chats SET "isLegacy"=true WHERE "threadId"=$1', [
        id("primary"),
      ]);
      await owner.query(
        `INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
         VALUES ($1,$2,$3,'everyone') ON CONFLICT DO NOTHING`,
        [id("primary-company"), id("space"), id("primary")],
      );
      await expect(
        call("T", (service, scope) =>
          service.setSharing(scope, {
            threadId: id("primary"),
            version: 0,
            recipients: [],
            readdUserIds: [],
            preview: false,
          }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        call("T", (service, scope) =>
          service.rename(scope, {
            threadId: id("primary"),
            title: "Private activity",
          }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("rejects direct removal of the primary company audience", async () => {
      await owner.query(
        `INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
         VALUES ($1,$2,$3,'everyone') ON CONFLICT DO NOTHING`,
        [id("primary-company"), id("space"), id("primary")],
      );
      await expect(
        owner.query('DELETE FROM koala_chats_shares WHERE "threadId"=$1', [id("primary")]),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        owner.query(
          'UPDATE koala_chats_shares SET "threadId"=$2 WHERE "threadId"=$1 AND recipient=\'everyone\'',
          [id("primary"), id("private")],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });

    it.each(["companyAdmin", "owner"])(
      "starts private oversight at acquisition of the %s role",
      async (role) => {
        await policy("owner_and_admins");
        await owner.query(
          `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt")
         VALUES ($1,$2,2,'user','[]',clock_timestamp() AT TIME ZONE 'UTC')`,
          [id("before-promotion"), id("private")],
        );
        await owner.query("SELECT pg_sleep(0.005)");
        if (role === "companyAdmin") {
          await owner.query(
            'INSERT INTO koala_company_admins ("spaceId","userId") VALUES ($1,$2)',
            [id("space"), id("L")],
          );
        } else {
          await owner.query(
            'UPDATE space_members SET role=\'member\' WHERE "spaceId"=$1 AND "userId"=$2',
            [id("space"), id("T")],
          );
          await owner.query(
            'UPDATE space_members SET role=\'owner\' WHERE "spaceId"=$1 AND "userId"=$2',
            [id("space"), id("L")],
          );
        }
        expect(await messageIds("L")).toEqual([]);
        await owner.query(
          `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt")
         VALUES ($1,$2,3,'user','[]',clock_timestamp() AT TIME ZONE 'UTC')`,
          [id("after-promotion"), id("private")],
        );
        expect(await messageIds("L")).toEqual([id("after-promotion")]);
      },
    );

    it("clears only helpers whose source message belongs to the cleared chat", async () => {
      const other = await call("M", (service, scope) =>
        service.create(scope, {
          botId: id("legal"),
          clientNonce: "other-helper-origin",
        }),
      );
      await owner.query(
        `INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId") VALUES ($1,$2,0,'user','[]',$3)`,
        [id("other-source"), other.threadId, id("M")],
      );
      for (const [name, source] of [
        ["own-helper", "old-message"],
        ["other-helper", "other-source"],
      ]) {
        await owner.query(
          `INSERT INTO threads (id,"spaceId","helperBotId","userId","historyCompactionSummary") VALUES ($1,$2,$3,$4,'Helper history')`,
          [id(name!), id("space"), id("legal"), id("M")],
        );
        await owner.query(
          `INSERT INTO runs (id,"spaceId","botId","threadId","taskId","userId",status,trigger,"sourceMessageId","updatedAt")
           VALUES ($1,$2,$3,$4,$5,$6,'completed','helper',$7,now())`,
          [
            id(`${name}-run`),
            id("space"),
            id("legal"),
            id(name!),
            id("task"),
            id("M"),
            id(source!),
          ],
        );
        await owner.query(
          `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,0,'bot','[]')`,
          [id(`${name}-message`), id(name!)],
        );
      }
      await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
        clearThread(runtime.prisma, {
          spaceId: id("space"),
          botId: id("legal"),
          threadId: id("private"),
        }),
      );
      expect(
        (await owner.query('SELECT id FROM messages WHERE "threadId"=$1', [id("other-helper")]))
          .rows,
      ).toEqual([{ id: id("other-helper-message") }]);
      expect(
        (await owner.query('SELECT id FROM messages WHERE "threadId"=$1', [id("own-helper")])).rows,
      ).toEqual([]);
      expect(
        (
          await owner.query('SELECT "historyCompactionSummary" FROM threads WHERE id=$1', [
            id("other-helper"),
          ])
        ).rows[0],
      ).toEqual({ historyCompactionSummary: "Helper history" });
    });

    it.each([false, true])(
      "does not let deletion of an unlinked root cascade into a read-only chat attachment (nested: %s)",
      async (nested) => {
        await policy("owner");
        await owner.query(
          `UPDATE messages SET "createdAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE id=$1`,
          [id("old-message")],
        );
        await owner.query(
          `UPDATE koala_chats_artifacts SET "createdAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE "artifactId"=$1`,
          [id("artifact")],
        );
        await owner.query(
          `INSERT INTO artifacts (id,"spaceId","botId","userId",name,"mimeType",size,hash,"storageKey") VALUES ($1,$2,$3,$4,'Root','text/plain',1,'invented','invented-root')`,
          [id("artifact-root"), id("space"), id("legal"), id("M")],
        );
        await owner.query('UPDATE artifacts SET "rootArtifactId"=$2,version=2 WHERE id=$1', [
          id("artifact"),
          id("artifact-root"),
        ]);
        await asPerson("T");
        if (nested) {
          await owner.query(
            `INSERT INTO artifacts (id,"spaceId","botId","userId",name,"mimeType",size,hash,"storageKey") VALUES ($1,$2,$3,$4,'Outer root','text/plain',1,'invented','invented-outer-root')`,
            [id("artifact-outer-root"), id("space"), id("legal"), id("M")],
          );
          expect(
            (
              await app.query(
                'UPDATE artifacts SET "rootArtifactId"=$2,version=2 WHERE id=$1 RETURNING id',
                [id("artifact-root"), id("artifact-outer-root")],
              )
            ).rowCount,
          ).toBe(1);
        }
        const rootId = id(nested ? "artifact-outer-root" : "artifact-root");
        expect(
          (await app.query("SELECT id FROM artifacts WHERE id=$1", [id("artifact")])).rows,
        ).toHaveLength(1);
        const deleted = await app.query("DELETE FROM artifacts WHERE id=$1 RETURNING id", [rootId]);
        expect(deleted.rowCount).toBe(0);
        expect(
          (await owner.query("SELECT id FROM artifacts WHERE id=$1", [id("artifact")])).rows,
        ).toHaveLength(1);
        await asPerson("M");
        expect(
          (await app.query("DELETE FROM artifacts WHERE id=$1 RETURNING id", [rootId])).rowCount,
        ).toBe(1);
        expect(
          (await owner.query("SELECT id FROM artifacts WHERE id=$1", [id("artifact")])).rows,
        ).toHaveLength(0);
      },
    );

    it.each(["UPDATE", "DELETE"])(
      "denies direct %s of attachments to an oversight reader",
      async (operation) => {
        await policy("owner");
        await owner.query(
          "UPDATE messages SET \"createdAt\"=(clock_timestamp() AT TIME ZONE 'UTC') WHERE id=$1",
          [id("old-message")],
        );
        await owner.query(
          'UPDATE koala_chats_artifacts SET "createdAt"=(clock_timestamp() AT TIME ZONE \'UTC\') WHERE "artifactId"=$1',
          [id("artifact")],
        );
        await asPerson("T");
        expect(
          (await app.query("SELECT id FROM artifacts WHERE id=$1", [id("artifact")])).rowCount,
        ).toBe(1);
        const statement =
          operation === "UPDATE"
            ? "UPDATE artifacts SET name='Changed by reader' WHERE id=$1 RETURNING id"
            : "DELETE FROM artifacts WHERE id=$1 RETURNING id";
        expect((await app.query(statement, [id("artifact")])).rowCount).toBe(0);
      },
    );

    it.each(["America/Los_Angeles", "Asia/Tokyo"])(
      "keeps policy and fork timestamps in UTC under %s",
      async (zone) => {
        await owner.query("SELECT set_config('TimeZone',$1,false)", [zone]);
        try {
          await policy("owner");
          const { rows } = await owner.query(
            `SELECT abs(extract(epoch FROM ("createdAt"-(clock_timestamp() AT TIME ZONE 'UTC')))) AS drift
           FROM koala_access_privacy_history WHERE "spaceId"=$1 ORDER BY "createdAt" DESC LIMIT 1`,
            [id("space")],
          );
          expect(Number(rows[0].drift)).toBeLessThan(2);
          await owner.query(
            `INSERT INTO koala_chats_exits ("spaceId","threadId","userId") VALUES ($1,$2,$3)`,
            [id("space"), id("private"), id("C")],
          );
          const exits = await owner.query(
            `SELECT abs(extract(epoch FROM ("leftAt"-(clock_timestamp() AT TIME ZONE 'UTC')))) AS drift FROM koala_chats_exits WHERE "threadId"=$1`,
            [id("private")],
          );
          expect(Number(exits.rows[0].drift)).toBeLessThan(2);
        } finally {
          await owner.query("SET TimeZone='UTC'");
        }
      },
    );

    it("does not allow an owner without agent access to rename or share", async () => {
      await owner.query("UPDATE koala_access_grants SET level='hidden' WHERE id=$1", [
        id("grant-M"),
      ]);
      await expect(
        call("M", (service, scope) =>
          service.rename(scope, { threadId: id("private"), title: "Renamed" }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        call("M", (service, scope) =>
          service.setSharing(scope, {
            threadId: id("private"),
            version: 0,
            recipients: [],
            readdUserIds: [],
            preview: false,
          }),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("never fans out private content or unread marks to oversight-only readers", async () => {
      await policy("owner_and_admins");
      const message = await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
        createThreadMessage(runtime.prisma, {
          threadId: id("private"),
          role: "user",
          authorUserId: id("M"),
          blocks: [{ kind: "text", text: "Private after widening" }],
        }),
      );
      const recipients = await koalaVisibleThreadRecipients(
        runtime.prisma,
        id("private"),
        [id("T"), id("A"), id("M")],
        { messageId: message.id },
      );
      expect(recipients).toEqual([id("M")]);
      expect(
        (
          await owner.query(
            'SELECT "userId" FROM thread_reads WHERE "threadId"=$1 AND "userId"=ANY($2::text[]) AND unread',
            [id("private"), [id("T"), id("A")]],
          )
        ).rows,
      ).toEqual([]);
      expect(
        (await owner.query('SELECT * FROM koala_chats_reads WHERE "threadId"=$1', [id("private")]))
          .rows,
      ).toEqual([]);
    });

    it("omits chats containing only pre-cutoff history from the oversight list", async () => {
      await policy("owner");
      const result = await call("T", (service, scope) => service.list(scope));
      expect(result.chats.some((chat) => chat.threadId === id("private"))).toBe(false);
    });

    it("hides raw thread counters from a partial-history reader while allowing newer messages", async () => {
      await policy("owner");
      await owner.query(
        `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt") VALUES ($1,$2,1233,'user','[]',clock_timestamp() AT TIME ZONE 'UTC')`,
        [id("after-cutoff"), id("private")],
      );
      await owner.query('UPDATE threads SET "nextMessageSeq"=1234 WHERE id=$1', [id("private")]);
      expect(await messageIds("T")).toEqual([id("after-cutoff")]);
      expect(
        (await app.query('SELECT "nextMessageSeq" FROM threads WHERE id=$1', [id("private")])).rows,
      ).toEqual([]);
    });
  });

  it("admits a new tenant artifact and hides it after association with another person's private chat", async () => {
    await asPerson("M");
    await app.query(
      `INSERT INTO artifacts (id,"spaceId","botId","userId",name,"mimeType",size,hash,"storageKey")
      VALUES ($1,$2,$3,$4,'invented.txt','text/plain',1,'invented','invented') RETURNING id`,
      [id("new-artifact"), id("space"), id("legal"), id("M")],
    );
    await owner.query(
      'INSERT INTO koala_chats_artifacts ("artifactId","threadId","messageId") VALUES ($1,$2,$3)',
      [id("new-artifact"), id("private"), id("old-message")],
    );
    await asPerson("L");
    expect(
      (await app.query("SELECT id FROM artifacts WHERE id=$1", [id("new-artifact")])).rows,
    ).toEqual([]);
  });

  it("records the first message title, actual response features, and attachment binding atomically", async () => {
    await owner.query('UPDATE threads SET "nextMessageSeq"=2 WHERE id=$1', [id("private")]);
    await owner.query(`UPDATE koala_chats SET title='' WHERE "threadId"=$1`, [id("private")]);
    await owner.query("UPDATE runs SET status='running' WHERE id=$1", [id("run")]);
    await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
      createThreadMessage(runtime.prisma, {
        threadId: id("private"),
        role: "user",
        authorUserId: id("M"),
        blocks: [{ kind: "text", text: "First personal request" }],
      }),
    );
    await koalaRecordChatFeatures(runtime.prisma, { id: id("run"), threadId: id("private") }, [
      "email",
      "actions",
    ]);
    const message = await runAsSystem("fixture completed response", () =>
      createThreadMessage(runtime.prisma, {
        threadId: id("private"),
        role: "bot",
        botId: id("legal"),
        runId: id("run"),
        blocks: [{ kind: "text", text: "Sent the invented email" }],
      }),
    );
    const title = await owner.query('SELECT title FROM koala_chats WHERE "threadId"=$1', [
      id("private"),
    ]);
    expect(title.rows[0].title).toBe("First personal request");
    const features = await owner.query(
      'SELECT feature FROM koala_chats_response_features WHERE "messageId"=$1 ORDER BY feature',
      [message.id],
    );
    expect(features.rows.map((row) => row.feature)).toEqual(["actions", "email"]);
  });

  it("does not expose earlier content through raw thread summaries or chat titles after widening", async () => {
    const secret = "Invented history before widening";
    await owner.query('UPDATE threads SET "historyCompactionSummary"=$1 WHERE id=$2', [
      secret,
      id("private"),
    ]);
    await owner.query('UPDATE koala_chats SET title=$1 WHERE "threadId"=$2', [
      secret,
      id("private"),
    ]);
    await policy("owner");
    await asPerson("T");
    const summaries = await app.query(
      'SELECT "historyCompactionSummary" FROM threads WHERE id=$1',
      [id("private")],
    );
    const titles = await app.query('SELECT title FROM koala_chats WHERE "threadId"=$1', [
      id("private"),
    ]);
    expect(JSON.stringify(summaries.rows)).not.toContain(secret);
    expect(JSON.stringify(titles.rows)).not.toContain(secret);
    expect(
      (
        await app.query('SELECT summary FROM koala_chats_summaries WHERE "threadId"=$1', [
          id("private"),
        ])
      ).rows,
    ).toEqual([]);
    expect(await messageIds("T")).toEqual([]);
    const source = [{ id: id("private") }];
    const partial = await runAsSystem("invented partial-history worker", () =>
      koalaLoadChatSummaries(runtime.prisma, source, { spaceId: id("space"), userId: id("T") }),
    );
    expect(partial[0]?.historyCompactionSummary).toBeNull();
    const own = await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
      koalaLoadChatSummaries(runtime.prisma, source),
    );
    expect(own[0]?.historyCompactionSummary).toBe(secret);
  });

  it("hides a new event that repeats a message from before the privacy cutoff", async () => {
    await policy("owner");
    await owner.query(
      `INSERT INTO events (id,"spaceId","botId","threadId",seq,type,payload)
      VALUES ($1,$2,$3,$4,2,'thread.message.updated',$5::jsonb)`,
      [
        id("late-old-message"),
        id("space"),
        id("legal"),
        id("private"),
        JSON.stringify({
          messageId: id("old-message"),
          blocks: [{ kind: "text", text: "Invented earlier answer repeated later" }],
        }),
      ],
    );
    await asPerson("T");
    expect(
      (await app.query("SELECT payload FROM events WHERE id=$1", [id("late-old-message")])).rows,
    ).toEqual([]);
    await asPerson("M");
    expect(
      (await app.query("SELECT payload FROM events WHERE id=$1", [id("late-old-message")])).rows,
    ).toHaveLength(1);
  });

  it("rotates the moved summary with existing keys, exports it, and clears it atomically", async () => {
    const encrypted = createDb(database!.runtimeUrl, {
      keyProvider: new LocalKeyProvider([{ id: "invented-summary-key", key: randomBytes(32) }]),
      encryptContent: true,
    });
    const secret = "Invented summary protected by the existing Thread cipher";
    try {
      await runAsSystem("invented summary rotation", async () => {
        await encrypted.prisma.thread.update({
          where: { id: id("private") },
          data: { historyCompactionSummary: secret },
        });
        const stored = async () =>
          (
            await owner.query('SELECT summary FROM koala_chats_summaries WHERE "threadId"=$1', [
              id("private"),
            ])
          ).rows[0]?.summary as string | undefined;
        const first = await stored();
        expect(first).not.toContain(secret);
        expect(ciphertextKeyId(first)).toBeTruthy();
        expect(
          (
            await owner.query('SELECT "historyCompactionSummary" FROM threads WHERE id=$1', [
              id("private"),
            ])
          ).rows[0].historyCompactionSummary,
        ).toBeNull();
        await encrypted.contentKeys.rotate(id("space"));
        await migrateContent(encrypted.prisma, { mode: "reencrypt" });
        expect(ciphertextKeyId(await stored())).not.toBe(ciphertextKeyId(first));
        const summaries = await koalaLoadChatSummaries(encrypted.prisma, [{ id: id("private") }]);
        expect(summaries[0]?.historyCompactionSummary).toBe(secret);
        expect(
          (await contentEncryptionStatus(encrypted.prisma)).tables.find(
            (row) => row.table === "threads",
          ),
        ).toMatchObject({ rows: 1, plaintext: 0 });
        const exported = [];
        for await (const row of exportContent(encrypted.prisma, { threadId: id("private") }))
          exported.push(row);
        expect(exported).toContainEqual(
          expect.objectContaining({ type: "thread", historyCompactionSummary: secret }),
        );
        await clearThread(encrypted.prisma, {
          threadId: id("private"),
          spaceId: id("space"),
          botId: id("legal"),
        });
        expect(await stored()).toBeUndefined();
        await encrypted.prisma.thread.update({
          where: { id: id("private") },
          data: { historyCompactionSummary: secret },
        });
        await encrypted.prisma.thread.delete({ where: { id: id("private") } });
        expect(await stored()).toBeUndefined();
      });
    } finally {
      await encrypted.prisma.$disconnect();
      await encrypted.pool.end();
    }
  });

  it("filters delayed notifications against the source message cutoff and current sharing", async () => {
    const recipients = [id("M"), id("T"), id("A"), id("L"), id("H"), id("X"), id("K")];
    const news = (message: string) =>
      koalaVisibleThreadRecipients(runtime.prisma, id("private"), recipients, {
        messageId: id(message),
      });
    expect(await news("old-message")).toEqual([id("M")]);
    await policy("owner");
    expect(await news("old-message")).toEqual([id("M")]);
    await owner.query(
      `INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId",status,trigger,"updatedAt","sourceMessageId")
      VALUES ($1,$2,$3,$4,$5,$6,'completed','user',now(),$7)`,
      [
        id("new-run-old-source"),
        id("space"),
        id("legal"),
        id("private"),
        id("M"),
        id("task"),
        id("old-message"),
      ],
    );
    expect(
      await koalaVisibleThreadRecipients(runtime.prisma, id("private"), recipients, {
        runId: id("new-run-old-source"),
      }),
    ).toEqual([id("M")]);
    await owner.query(
      `INSERT INTO thread_reads ("threadId","spaceId","userId",unread) VALUES ($1,$2,$3,true)`,
      [id("private"), id("space"), id("T")],
    );
    expect(
      (await call("T", (service, scope) => service.list(scope))).chats.find(
        (chat) => chat.threadId === id("private"),
      ),
    ).toBeUndefined();
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,2,'user','[]')`,
      [id("new-message"), id("private")],
    );
    expect(new Set(await news("new-message"))).toEqual(new Set([id("M")]));
    await share("user", "L");
    expect(new Set(await news("old-message"))).toEqual(new Set([id("M"), id("L")]));
    await call("L", (service, scope) => service.leave(scope, id("private")));
    expect(await news("old-message")).toEqual([id("M")]);
  });

  it("keeps agent-wide memory receipts but removes every private source reference", async () => {
    await runAsSystem("invented private memory receipt", () =>
      runtime.prisma.memoryReceipt.create({
        data: {
          id: id("receipt"),
          spaceId: id("space"),
          path: "notes/invented.md",
          botId: id("legal"),
          botName: "Legal",
          userName: "M",
          sourceThreadId: id("private"),
          sourceMessageId: id("old-message"),
          sourceAuthorName: "M",
          toolName: "write",
        },
      }),
    );
    const rows = await koalaChatMemoryReceipts(
      runtime.prisma,
      { spaceId: id("space"), userId: id("T") },
      "notes/invented.md",
    );
    expect(rows).toEqual([
      expect.objectContaining({
        id: id("receipt"),
        sourceThreadId: null,
        sourceMessageId: null,
        sourceAuthorName: null,
      }),
    ]);
    const own = await koalaChatMemoryReceipts(
      runtime.prisma,
      { spaceId: id("space"), userId: id("M") },
      "notes/invented.md",
    );
    expect(own[0]).toMatchObject({
      sourceThreadId: id("private"),
      sourceMessageId: id("old-message"),
    });
  });

  it("cannot retrieve personal history through another chat or an unattended run", async () => {
    const scope = {
      spaceId: id("space"),
      botId: id("legal"),
      threadId: id("primary"),
      userId: id("M"),
      allowMyChats: true,
    };
    const search = (inputScope: typeof scope | Omit<typeof scope, "userId">, all = false) =>
      runAsSystem("history tool running in executor", () =>
        searchHistory(runtime.prisma, inputScope, {
          query: "Before widening",
          ...(all ? { scope: "my_chats" as const } : {}),
        }),
      );
    expect(JSON.stringify(await search(scope, true))).not.toContain(id("old-message"));
    expect(JSON.stringify(await search({ ...scope, threadId: id("private") }, false))).toContain(
      id("old-message"),
    );
    const { userId: _sender, ...automated } = scope;
    expect(
      JSON.stringify(await search({ ...automated, threadId: id("private") }, false)),
    ).not.toContain(id("old-message"));
  });

  it("keeps migrated activity shared and available to unattended history", async () => {
    await owner.query('UPDATE koala_chats SET "isLegacy"=true WHERE "threadId"=$1', [
      id("primary"),
    ]);
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks)
      VALUES ($1,$2,1,'user','[{"kind":"text","text":"Invented company activity"}]')`,
      [id("legacy-activity"), id("primary")],
    );
    await expect(
      owner.query('DELETE FROM koala_chats_shares WHERE "threadId"=$1', [id("primary")]),
    ).rejects.toMatchObject({ code: "23514" });
    const found = await runAsSystem("history of unattended agent activity", () =>
      searchHistory(
        runtime.prisma,
        { spaceId: id("space"), botId: id("legal"), threadId: id("primary"), allowMyChats: true },
        { query: "company activity" },
      ),
    );
    expect(JSON.stringify(found)).toContain(id("legacy-activity"));
  });

  it("preserves primary and personal destinations when exporting even empty conversations", async () => {
    const rows = await runAsTenant({ spaceId: id("space"), userId: id("M") }, () =>
      koalaArchiveChatThreads(runtime.prisma, [
        { id: id("primary"), isPrimary: true },
        { id: id("private"), isPrimary: false },
      ]),
    );
    expect(rows).toMatchObject([
      { id: id("primary"), isPrimary: true },
      { id: id("private"), isPrimary: false },
    ]);
  });

  it("covers every current chat reference before startup", async () => {
    await runAsSystem("verify chat policy coverage", () => koalaAssertChatCoverage(runtime.prisma));
  });

  it("allows multiple personal chats without changing the main bot relation", async () => {
    const primary = await owner.query('SELECT "primaryBotId" FROM threads WHERE id=$1', [
      id("primary"),
    ]);
    expect(primary.rows).toEqual([{ primaryBotId: id("legal") }]);
    expect(await readable("M")).toBe(true);
    expect(await messageIds("M")).toEqual([id("old-message")]);
    await expect(
      owner.query('INSERT INTO threads (id,"spaceId","botId","userId") VALUES ($1,$2,$3,$4)', [
        id("duplicate-primary"),
        id("space"),
        id("legal"),
        id("T"),
      ]),
    ).rejects.toMatchObject({ code: "23505" });
  });

  const legacyTarget = (person: string) => {
    const scope = { spaceId: id("space"), userId: id(person) };
    return runAsTenant(scope, () =>
      createKoalaChatsService(runtime.prisma).legacyTarget(scope, id("legal")),
    );
  };
  const call = <T>(
    person: string,
    work: (
      service: ReturnType<typeof createKoalaChatsService>,
      scope: { spaceId: string; userId: string },
    ) => Promise<T>,
  ) => {
    const scope = { spaceId: id(person === "X" ? "other" : "space"), userId: id(person) };
    return runAsTenant(scope, () => work(createKoalaChatsService(runtime.prisma), scope));
  };
  it("keeps a readable migrated principal conversation as the legacy target", async () => {
    await owner.query('UPDATE koala_chats SET "isLegacy"=true WHERE "threadId"=$1', [
      id("primary"),
    ]);
    expect(await legacyTarget("L")).toBe(id("primary"));
  });
  it("uses the caller's most recent personal chat when no migrated principal is readable", async () => {
    expect(await legacyTarget("M")).toBe(id("private"));
  });
  it("creates one stable private legacy target even without activity access and concurrent first opens", async () => {
    await owner.query('UPDATE koala_access_grants SET "ownBoundaries"=$2 WHERE id=$1', [
      id("grant-L"),
      JSON.stringify({ ...boundaries, activity: false }),
    ]);
    const [left, right] = await Promise.all([legacyTarget("L"), legacyTarget("L")]);
    expect(left).toBe(right);
    expect(left).not.toBe(id("primary"));
    expect(await legacyTarget("L")).toBe(left);
    expect(
      (
        await owner.query(
          'SELECT "threadId" FROM koala_chats WHERE "ownerUserId"=$1 AND kind=\'personal\'',
          [id("L")],
        )
      ).rows,
    ).toHaveLength(1);
    expect(
      (await owner.query('SELECT id FROM koala_chats_shares WHERE "threadId"=$1', [left])).rows,
    ).toEqual([]);
  });

  it.each(["L", "C", "H", "X", "K", "T", "A"])(
    "makes M's private chat indistinguishable from a missing chat for %s under nobody",
    async (person) => {
      await policy("nobody");
      expect(await readable(person)).toBe(false);
      expect(await readable(person)).toBe(await readable(person, "missing"));
      expect(await messageIds(person)).toEqual([]);
      expect((await app.query("SELECT id FROM threads WHERE id=$1", [id("private")])).rows).toEqual(
        [],
      );
    },
  );

  it("restricts owner and administrator reads to messages written after widening", async () => {
    await policy("owner");
    expect(await readable("T")).toBe(false);
    expect(await readable("A")).toBe(false);
    expect(await messageIds("T")).toEqual([]);
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"botId") VALUES ($1,$2,2,'bot','[]',$3)`,
      [id("owner-message"), id("private"), id("legal")],
    );
    expect(await messageIds("T")).toEqual([id("owner-message")]);
    await policy("owner_and_admins");
    expect(await messageIds("A")).toEqual([]);
    expect(await messageIds("T")).toEqual([id("owner-message")]);
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"botId") VALUES ($1,$2,3,'bot','[]',$3)`,
      [id("admin-message"), id("private"), id("legal")],
    );
    expect(await messageIds("A")).toEqual([id("admin-message")]);
    await policy("owner");
    expect(await readable("A")).toBe(false);
    await policy("nobody");
    expect(await messageIds("T")).toEqual([]);
  });

  it("shares all history with a team and person but never its hidden member", async () => {
    await share("team", "sales");
    await share("user", "L");
    expect(await messageIds("C")).toEqual([id("old-message")]);
    expect(await messageIds("L")).toEqual([id("old-message")]);
    expect(await messageIds("H")).toEqual([]);
    expect(await messageIds("T")).toEqual([]);
  });

  it("requires the activity boundary for a limited person's new primary chat", async () => {
    expect(await readable("L", "primary")).toBe(true);
    await owner.query('UPDATE koala_access_grants SET "ownBoundaries"=$2 WHERE id=$1', [
      id("grant-L"),
      JSON.stringify({ ...boundaries, activity: false }),
    ]);
    expect(await readable("L", "primary")).toBe(false);
    expect(await readable("M", "primary")).toBe(true);
  });

  it("rejects hidden recipients and prevents recipients or oversight readers from changing sharing", async () => {
    await expect(
      call("M", (service, scope) =>
        service.setSharing(scope, {
          threadId: id("private"),
          version: 0,
          recipients: [{ kind: "user", id: id("H") }],
          readdUserIds: [],
          preview: false,
        }),
      ),
    ).rejects.toThrow("Choose only people and teams");
    await share("user", "L");
    await expect(
      call("L", (service, scope) =>
        service.rename(scope, { threadId: id("private"), title: "Not mine" }),
      ),
    ).rejects.toThrow("Only the person");
    await policy("owner");
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,2,'user','[]')`,
      [id("sharing-after-cutoff"), id("private")],
    );
    await expect(
      call("T", (service, scope) =>
        service.setSharing(scope, {
          threadId: id("private"),
          version: 0,
          recipients: [],
          readdUserIds: [],
          preview: false,
        }),
      ),
    ).rejects.toThrow("Only the person");
  });

  it("returns precise warning counts, requires the same preview, and saves sharing idempotently", async () => {
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"botId") VALUES ($1,$2,2,'bot','[]',$3)`,
      [id("second-reply"), id("private"), id("legal")],
    );
    await owner.query(
      `INSERT INTO koala_chats_response_features ("threadId","messageId",feature) VALUES ($1,$2,'memory'),($1,$2,'email'),($1,$3,'memory')`,
      [id("private"), id("old-message"), id("second-reply")],
    );
    const input = {
      threadId: id("private"),
      version: 0,
      recipients: [
        { kind: "user" as const, id: id("L") },
        { kind: "team" as const, id: id("sales") },
      ],
      readdUserIds: [],
      preview: false,
    };
    const warning = await call("M", (service, scope) => service.setSharing(scope, input));
    expect(warning).toMatchObject({
      saved: false,
      version: 0,
      provenance: "recorded",
      warnings: [
        { feature: "email", responses: 1 },
        { feature: "memory", responses: 2 },
      ],
    });
    expect(await readable("L")).toBe(false);
    const saved = await call("M", (service, scope) =>
      service.setSharing(scope, { ...input, warningToken: warning.warningToken! }),
    );
    expect(saved).toMatchObject({ saved: true, version: 1 });
    expect(await messageIds("L")).toEqual([id("old-message"), id("second-reply")]);
    expect(await readable("H")).toBe(false);
    expect(await call("M", (service, scope) => service.setSharing(scope, input))).toMatchObject({
      saved: true,
      version: 1,
    });
    expect(
      (
        await owner.query(
          `SELECT id FROM koala_chats_changes WHERE "threadId"=$1 AND kind='shared'`,
          [id("private")],
        )
      ).rows,
    ).toHaveLength(1);
  });

  it("omits the warning when no response used a faculty a recipient lacks", async () => {
    await owner.query(
      `INSERT INTO koala_chats_response_features ("threadId","messageId",feature) VALUES ($1,$2,'activity')`,
      [id("private"), id("old-message")],
    );
    expect(
      await call("M", (service, scope) =>
        service.setSharing(scope, {
          threadId: id("private"),
          version: 0,
          recipients: [{ kind: "user", id: id("L") }],
          readdUserIds: [],
          preview: false,
        }),
      ),
    ).toMatchObject({ saved: true, warnings: [], provenance: "recorded_zero" });
  });

  it("keeps unrecorded migrated answers in company activity with a fixed audience", async () => {
    await owner.query('UPDATE koala_chats SET "isLegacy"=true WHERE "threadId"=$1', [
      id("primary"),
    ]);
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt") VALUES ($1,$2,1,'bot','[]',now()-interval '1 day')`,
      [id("legacy-answer"), id("primary")],
    );
    await expect(
      call("T", (service, scope) =>
        service.setSharing(scope, {
          threadId: id("primary"),
          version: 0,
          recipients: [{ kind: "user", id: id("L") }],
          readdUserIds: [],
          preview: false,
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await asPerson("L");
    expect(
      (await app.query('SELECT id FROM messages WHERE "threadId"=$1', [id("primary")])).rows,
    ).toEqual([{ id: id("legacy-answer") }]);
  });

  it("persists a personal departure until explicit re-add and keeps the person's messages", async () => {
    const initial = {
      threadId: id("private"),
      version: 0,
      recipients: [{ kind: "team" as const, id: id("sales") }],
      readdUserIds: [],
      preview: false,
    };
    await call("M", (service, scope) => service.setSharing(scope, initial));
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId") VALUES ($1,$2,2,'user','[]',$3)`,
      [id("C-message"), id("private"), id("C")],
    );
    await call("C", (service, scope) => service.leave(scope, id("private")));
    expect(await readable("C")).toBe(false);
    const state = await call("M", (service, scope) => service.sharing(scope, id("private")));
    expect(state.departed.map((row) => row.id)).toContain(id("C"));
    await call("M", (service, scope) =>
      service.setSharing(scope, {
        ...initial,
        version: 1,
        recipients: [...initial.recipients, { kind: "user", id: id("L") }],
      }),
    );
    expect(await readable("C")).toBe(false);
    await call("M", (service, scope) =>
      service.setSharing(scope, {
        ...initial,
        version: 2,
        recipients: [...initial.recipients, { kind: "user", id: id("C") }],
        readdUserIds: [id("C")],
      }),
    );
    expect(await messageIds("C")).toContain(id("C-message"));
  });

  it("records only the first private opening per reader and UTC day and shows it only to the owner", async () => {
    await policy("owner_and_admins");
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,2,'user','[]')`,
      [id("audited-message"), id("private")],
    );
    await call("T", (service, scope) => service.open(scope, id("private")));
    const first = (await call("M", (service, scope) => service.traces(scope, id("private")))).reads;
    await call("T", (service, scope) => service.open(scope, id("private")));
    await call("A", (service, scope) => service.open(scope, id("private")));
    const after = (await call("M", (service, scope) => service.traces(scope, id("private")))).reads;
    expect(after).toHaveLength(2);
    expect(after.find((row) => row.readerUserId === id("T"))).toEqual(first[0]);
    expect(
      (await call("T", (service, scope) => service.traces(scope, id("private")))).reads,
    ).toEqual([]);
    await asPerson("T");
    expect(
      (await app.query('SELECT * FROM koala_chats_reads WHERE "threadId"=$1', [id("private")]))
        .rows,
    ).toEqual([]);
    expect((await call("T", (service, scope) => service.open(scope, id("private")))).title).toBe(
      "",
    );
  });

  it("returns the same error for missing and inaccessible chat operations", async () => {
    for (const person of ["L", "C", "H", "X", "K"]) {
      const error = await call(person, (service, scope) =>
        service.open(scope, id("private")),
      ).catch((error) => ({ name: error.name, message: error.message }));
      const missing = await call(person, (service, scope) =>
        service.open(scope, id("missing")),
      ).catch((error) => ({ name: error.name, message: error.message }));
      expect(error).toEqual(missing);
      expect(error).toEqual({ name: "IsolationError", message: "Resource not found" });
    }
  });

  it("makes a personal exit override a team until the owner explicitly adds the person", async () => {
    await share("team", "sales");
    await owner.query(
      'INSERT INTO koala_chats_exits ("spaceId","threadId","userId") VALUES ($1,$2,$3)',
      [id("space"), id("private"), id("C")],
    );
    expect(await readable("C")).toBe(false);
    await share("user", "C");
    // The service removes the exit only for an explicit personal re-add, atomically.
    await owner.query('DELETE FROM koala_chats_exits WHERE "threadId"=$1 AND "userId"=$2', [
      id("private"),
      id("C"),
    ]);
    expect(await messageIds("C")).toEqual([id("old-message")]);
  });

  it("keeps only the owner's history after loss of agent access", async () => {
    await share("user", "L");
    await owner.query('DELETE FROM koala_access_grants WHERE "userId"=ANY($1::text[])', [
      [id("M"), id("L")],
    ]);
    expect(await messageIds("M")).toEqual([id("old-message")]);
    expect(await messageIds("L")).toEqual([]);
    await asPerson("M");
    expect((await app.query("SELECT id FROM bots WHERE id=$1", [id("legal")])).rows).toEqual([]);
    expect(
      (await app.query("SELECT koala_can_write_thread($1) AS allowed", [id("private")])).rows[0]
        .allowed,
    ).toBe(false);
  });

  it("does not permit caller-supplied identities to impersonate the owner", async () => {
    await asPerson("L");
    expect(
      (await app.query("SELECT koala_can_read_thread($1,$2) AS allowed", [id("private"), id("M")]))
        .rows[0].allowed,
    ).toBe(false);
  });

  it("closes an open recipient stream immediately after the owner revokes sharing", async () => {
    await share("user", "L");
    const listener = new Client({ connectionString: database!.migrationUrl });
    const callbacks = new Map<string, () => void>();
    await listener.connect();
    await listener.query("LISTEN rakazo_events");
    listener.on("notification", (event) =>
      callbacks.get(JSON.parse(event.payload ?? "{}").topic)?.(),
    );
    const controller = new AbortController();
    const stream = followThreadEvents(
      runtime.prisma,
      id("private"),
      0,
      {
        describe: () => ({
          id: "chat-test",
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
    const scope = { spaceId: id("space"), userId: id("L") };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      expect((await runAsTenant(scope, () => stream.next())).done).toBe(false);
      const stopped = expect(runAsTenant(scope, () => stream.next())).rejects.toMatchObject({
        name: "IsolationError",
        message: "Resource not found",
      });
      await call("M", (service, ownerScope) =>
        service.setSharing(ownerScope, {
          threadId: id("private"),
          version: 0,
          recipients: [],
          readdUserIds: [],
          preview: false,
        }),
      );
      await Promise.race([
        stopped,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Revoked stream remained open for 2 seconds")),
            2000,
          );
        }),
      ]);
      expect(callbacks.size).toBe(0);
    } finally {
      clearTimeout(timer);
      controller.abort();
      await stream.return(undefined);
      await listener.end();
    }
  });

  it("requires sharing before a person call and does not mutate its audience", async () => {
    const scope = { spaceId: id("space"), userId: id("M") };
    await expect(
      runAsTenant(scope, () =>
        runtime.prisma.$transaction((tx) =>
          koalaRequireChatCallReaders(tx, scope, id("private"), [id("L")]),
        ),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readable("L")).toBe(false);
    await share("user", "L");
    await runAsTenant(scope, () =>
      runtime.prisma.$transaction((tx) =>
        koalaRequireChatCallReaders(tx, scope, id("private"), [id("L")]),
      ),
    );
  });

  it("rejects unsigned machine runs on personal chats and runs with another sender's identity", async () => {
    await expect(
      owner.query("UPDATE runs SET trigger='webhook' WHERE id=$1", [id("run")]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runAsSystem("test unlinked personal run", () =>
        koalaAssertRunChat(runtime.prisma, {
          id: id("run"),
          threadId: id("private"),
          spaceId: id("space"),
          userId: id("M"),
        }),
      ),
    ).rejects.toMatchObject({ name: "IsolationError" });
    await owner.query("UPDATE messages SET role='user',\"authorUserId\"=$2 WHERE id=$1", [
      id("old-message"),
      id("M"),
    ]);
    await owner.query('UPDATE runs SET "sourceMessageId"=$2 WHERE id=$1', [
      id("run"),
      id("old-message"),
    ]);
    await runAsSystem("test authenticated sender", () =>
      koalaAssertRunChat(runtime.prisma, {
        id: id("run"),
        threadId: id("private"),
        spaceId: id("space"),
        userId: id("M"),
      }),
    );
    await expect(
      runAsSystem("test mismatched sender", () =>
        koalaAssertRunChat(runtime.prisma, {
          id: id("run"),
          threadId: id("private"),
          spaceId: id("space"),
          userId: id("L"),
        }),
      ),
    ).rejects.toMatchObject({ name: "IsolationError" });
  });

  it("denies writes through both the service guard and direct restricted SQL after losing the agent", async () => {
    await owner.query('DELETE FROM koala_access_grants WHERE "userId"=$1', [id("M")]);
    const scope = { spaceId: id("space"), userId: id("M") };
    await expect(
      runAsTenant(scope, () => koalaRequireWritableThread(runtime.prisma, scope, id("private"))),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await asPerson("M");
    expect(
      (
        await app.query("UPDATE messages SET blocks='[]' WHERE id=$1 RETURNING id", [
          id("old-message"),
        ])
      ).rows,
    ).toEqual([]);
    expect(
      (await app.query("DELETE FROM messages WHERE id=$1 RETURNING id", [id("old-message")])).rows,
    ).toEqual([]);
  });

  it("hides real rows in every core chat table, including uploaded attachments without a run", async () => {
    await share("user", "C");
    await owner.query(
      `INSERT INTO koala_chats_exits ("spaceId","threadId","userId") VALUES ($1,$2,$3);
      `,
      [id("space"), id("private"), id("C")],
    );
    await owner.query(
      `INSERT INTO koala_chats_reads ("spaceId","threadId","readerUserId","readerName","readerRole",day)
      VALUES ($1,$2,$3,'T','owner',current_date)`,
      [id("space"), id("private"), id("T")],
    );
    await owner.query(
      `INSERT INTO koala_chats_changes (id,"spaceId","threadId","actorUserId","actorName",kind)
      VALUES ($1,$2,$3,$4,'M','created')`,
      [id("change"), id("space"), id("private"), id("M")],
    );
    await owner.query(
      `INSERT INTO koala_chats_response_features ("threadId","messageId",feature) VALUES ($1,$2,'email')`,
      [id("private"), id("old-message")],
    );
    await owner.query(
      `INSERT INTO koala_chats_run_features ("threadId","runId",feature) VALUES ($1,$2,'email')`,
      [id("private"), id("run")],
    );
    await owner.query(
      "UPDATE threads SET \"historyCompactionSummary\"='Invented private summary' WHERE id=$1",
      [id("private")],
    );
    await asPerson("L");
    for (const [table, key] of [
      ["threads", "private"],
      ["messages", "old-message"],
      ["events", "event"],
      ["tasks", "task"],
      ["runs", "run"],
      ["artifacts", "artifact"],
      ["steering_messages", "steering"],
    ]) {
      const sql = `SELECT id FROM ${escapeIdentifier(table!)} WHERE id=$1`;
      expect((await owner.query(sql, [id(key!)])).rows, table).toHaveLength(1);
      expect((await app.query(sql, [id(key!)])).rows, table).toEqual([]);
    }
    for (const table of [
      "koala_chats",
      "koala_chats_shares",
      "koala_chats_exits",
      "koala_chats_reads",
      "koala_chats_changes",
      "koala_chats_response_features",
      "koala_chats_run_features",
      "koala_chats_artifacts",
      "koala_chats_summaries",
    ]) {
      const sql = `SELECT * FROM ${escapeIdentifier(table)} WHERE "threadId"=$1`;
      expect((await owner.query(sql, [id("private")])).rows, table).toHaveLength(1);
      expect((await app.query(sql, [id("private")])).rows, table).toEqual([]);
    }
    expect(
      (await owner.query('SELECT * FROM thread_reads WHERE "threadId"=$1', [id("private")])).rows,
    ).toHaveLength(1);
    expect(
      (await app.query('SELECT * FROM thread_reads WHERE "threadId"=$1', [id("private")])).rows,
    ).toEqual([]);
  });

  it("independent review: hides real rows in every internal chat reference from nonrecipients", async () => {
    const fixtures = await seedKoalaChatReferenceRows(owner, id);
    expect(fixtures.length).toBeGreaterThan(30);
    for (const row of fixtures) {
      expect((await owner.query(row.query, row.values)).rows[0].count, row.table).toBeGreaterThan(
        0,
      );
      for (const person of ["L", "H", "X", "K"]) {
        await asPerson(person);
        expect((await app.query(row.query, row.values)).rows, `${person}:${row.table}`).toEqual([
          { count: 0 },
        ]);
      }
    }
    expect((await app.query("SELECT * FROM koala_chats_installation")).rows).toEqual([]);
  });

  it("independent review: applies the cutoff to populated child tables and their aggregates", async () => {
    const fixtures = await seedKoalaChatReferenceRows(owner, id);
    await policy("owner_and_admins");
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks) VALUES ($1,$2,2,'user','[]')`,
      [id("after-aggregate-cutoff"), id("private")],
    );
    for (const person of ["T", "A"]) {
      await asPerson(person);
      for (const row of fixtures) {
        expect((await app.query(row.query, row.values)).rows, `${person}:${row.table}`).toEqual([
          { count: row.table === "messages" ? 1 : 0 },
        ]);
      }
      expect(
        (await app.query('SELECT "nextMessageSeq" FROM threads WHERE id=$1', [id("private")])).rows,
      ).toEqual([]);
    }
  });

  it("updates the latest message date only when a batch advances it", async () => {
    await owner.query(`CREATE TEMP TABLE koala_chat_update_count (value INTEGER);
      CREATE FUNCTION koala_chats_test_count_updates() RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN INSERT INTO pg_temp.koala_chat_update_count VALUES (1); RETURN NULL; END $$;
      CREATE TRIGGER koala_chats_test_count_updates AFTER UPDATE OF "latestMessageAt" ON koala_chats
        FOR EACH ROW EXECUTE FUNCTION koala_chats_test_count_updates()`);
    try {
      await owner.query(
        `INSERT INTO messages (id,"threadId",seq,role,blocks,"createdAt")
        SELECT $1||'-same-date-'||n,$2,100+n,'user','[]',TIMESTAMP '2030-01-01'
        FROM generate_series(1,10) n`,
        [prefix, id("private")],
      );
      expect(
        (await owner.query("SELECT count(*)::int AS count FROM koala_chat_update_count")).rows,
      ).toEqual([{ count: 1 }]);
    } finally {
      await owner.query(`DROP TRIGGER koala_chats_test_count_updates ON koala_chats;
        DROP FUNCTION koala_chats_test_count_updates(); DROP TABLE koala_chat_update_count`);
    }
  });

  it("records indexed plans for 5,000 messages with 200 agents, 50 teams and 10,000 grants", async () => {
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks)
      SELECT $1||'-dense-message-'||n,$2,n+1,'user','[]'::jsonb FROM generate_series(1,4999) n`,
      [prefix, id("private")],
    );
    await owner.query(
      `INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
      SELECT $1||'-dense-bot-'||n,$2,$3,'Invented','blue',now() FROM generate_series(1,199) n`,
      [prefix, id("space"), id("T")],
    );
    await owner.query(
      `INSERT INTO koala_access_teams (id,"spaceId",name)
      SELECT $1||'-dense-team-'||n,$2,'Team '||n FROM generate_series(1,50) n`,
      [prefix, id("space")],
    );
    await owner.query(
      `INSERT INTO koala_access_team_members ("spaceId","teamId","userId")
      SELECT "spaceId",id,$2 FROM koala_access_teams WHERE "spaceId"=$1 AND id LIKE $3`,
      [id("space"), id("L"), `${prefix}-dense-team-%`],
    );
    await owner.query(
      `INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"teamId",level,"ownBoundaries")
      SELECT b.id||'-dense-grant-'||n,b."spaceId",b.id,'team',$2||'-dense-team-'||n,
        CASE WHEN n%3=0 THEN 'hidden' WHEN n%3=1 THEN 'limited' ELSE 'full' END,
        CASE WHEN n%3=1 THEN $3::jsonb ELSE NULL END FROM bots b CROSS JOIN generate_series(1,50) n WHERE b."spaceId"=$1`,
      [id("space"), prefix, JSON.stringify(boundaries)],
    );
    await share("user", "L");
    // Other conversations make this a selective lookup, rather than asking the planner
    // to use an index while the requested chat is the entire messages table.
    await owner.query(
      `INSERT INTO messages (id,"threadId",seq,role,blocks)
      SELECT $1||'-other-chat-message-'||n,$2,n,'user',jsonb_build_array(jsonb_build_object('kind','text','text',repeat('Invented unrelated history. ',20)))
      FROM generate_series(1,45000) n`,
      [prefix, id("primary")],
    );
    await owner.query(
      "ANALYZE messages; ANALYZE bots; ANALYZE koala_access_grants; ANALYZE koala_access_team_members; ANALYZE koala_chats; ANALYZE koala_chats_shares",
    );
    await asPerson("L");
    const sql =
      'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT * FROM messages WHERE "threadId"=$1 ORDER BY seq';
    const role = (await app.query("SELECT current_user AS role")).rows[0].role as string;
    let before: unknown;
    await owner.query("BEGIN");
    try {
      // Only the new chat policies are removed; the existing agent barrier stays enabled.
      const policies = await owner.query(
        "SELECT tablename,policyname FROM pg_policies WHERE schemaname='public' AND policyname IN ('koala_chats_visibility','koala_chats_parent_visibility')",
      );
      for (const row of policies.rows)
        await owner.query(
          `DROP POLICY ${escapeIdentifier(row.policyname)} ON ${escapeIdentifier(row.tablename)}`,
        );
      await owner.query(
        "SELECT set_config('app.space_id',$1,true),set_config('app.user_id',$2,true)",
        [id("space"), id("L")],
      );
      await owner.query(`SET LOCAL ROLE ${escapeIdentifier(role)}`);
      before = (await owner.query(sql, [id("private")])).rows[0]["QUERY PLAN"];
    } finally {
      await owner.query("ROLLBACK");
    }
    const after = (await app.query(sql, [id("private")])).rows[0]["QUERY PLAN"];
    if (process.env.KOALA_CHATS_REPORT_DIR) {
      mkdirSync(process.env.KOALA_CHATS_REPORT_DIR, { recursive: true });
      writeFileSync(
        join(process.env.KOALA_CHATS_REPORT_DIR, "piani-messaggi.json"),
        JSON.stringify({ before, after }, null, 2),
      );
    }
    expect(after[0].Plan["Actual Rows"]).toBe(5000);
    expect(after[0]["Execution Time"]).toBeLessThan(50);
    const nodes: Array<Record<string, unknown>> = [];
    const visit = (node: Record<string, unknown>) => {
      nodes.push(node);
      for (const child of (node.Plans ?? []) as Array<Record<string, unknown>>) visit(child);
    };
    visit(after[0].Plan);
    expect(
      nodes.some(
        (node) => node["Relation Name"] === "messages" && node["Node Type"] === "Seq Scan",
      ),
    ).toBe(false);
  }, 120_000);

  it("registers restrictive policies for every chat-owned fork table", async () => {
    const rows = await owner.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'koala_chats%'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='threadId')
      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND NOT p.polpermissive
        AND p.polname='koala_chats_visibility')`,
    );
    expect(rows.rows).toEqual([]);
  });

  it("reapplies new migrations without duplicating shares or regranting removed access", async () => {
    const root = new URL("../prisma/migrations/", import.meta.url);
    const names = readdirSync(root)
      .filter((name) => name.includes("_koala_chats_"))
      .sort();
    expect(names.length).toBeGreaterThan(0);
    await share("user", "L");
    await owner.query('DELETE FROM koala_chats_shares WHERE "threadId"=$1', [id("private")]);
    // Reproduce pre-correction development data; the installed invariant now refuses this write.
    await owner.query(
      "ALTER TABLE koala_chats_shares DISABLE TRIGGER koala_chats_primary_audience",
    );
    try {
      await owner.query('UPDATE koala_chats SET "isLegacy"=true WHERE "threadId"=$1', [
        id("primary"),
      ]);
      await owner.query('DELETE FROM koala_chats_shares WHERE "threadId"=$1', [id("primary")]);
    } finally {
      await owner.query(
        "ALTER TABLE koala_chats_shares ENABLE TRIGGER koala_chats_primary_audience",
      );
    }
    for (const name of names) {
      await owner.query(readFileSync(new URL(`${name}/migration.sql`, root), "utf8"));
    }
    expect(await readable("L")).toBe(false);
    expect(
      (
        await owner.query('SELECT recipient FROM koala_chats_shares WHERE "threadId"=$1', [
          id("primary"),
        ])
      ).rows,
    ).toEqual([{ recipient: "everyone" }]);
    expect(
      (await owner.query('SELECT id FROM koala_chats_shares WHERE "threadId"=$1', [id("private")]))
        .rows,
    ).toEqual([]);
  });
});

suite("Koala chat installation over existing stage-one data", () => {
  it("preserves old ids and audiences, uses the owner for a departed creator, and replays safely", async () => {
    const dataKey = {
      id: "invented-migration-key",
      spaceId: "installation",
      version: 1,
      key: randomBytes(32),
    };
    const location = {
      table: "threads",
      column: "historyCompactionSummary",
      rowId: "departed",
      owner: "departed",
    };
    const cipher = encryptText(dataKey, location, "Invented encrypted summary before installation");
    const database = await createKoalaChatsTestDatabase({
      beforeChats: async (url) => {
        const old = new Client({ connectionString: url });
        await old.connect();
        try {
          await old.query(`INSERT INTO "user" (id,name,email,"updatedAt")
          SELECT p,p,p||'@migration.example.test',now() FROM unnest(ARRAY['T','M','L','departed']) p;
          INSERT INTO organization (id,name,slug,"createdAt") VALUES ('installation','Invented installation','installation',now());
          INSERT INTO spaces (id,"organizationId",name) VALUES ('installation','installation','Invented installation');
          INSERT INTO member (id,"organizationId","userId",role,"createdAt")
            SELECT p,'installation',p,CASE WHEN p='T' THEN 'owner' ELSE 'member' END,now() FROM unnest(ARRAY['T','M','L']) p;
          INSERT INTO space_members (id,"organizationId","spaceId","userId",role,"createdAt")
            SELECT p,'installation','installation',p,CASE WHEN p='T' THEN 'owner' ELSE 'member' END,now() FROM unnest(ARRAY['T','M','L']) p;
          INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
            SELECT p,'installation',p,'Invented agent','blue',now() FROM unnest(ARRAY['M','departed']) p;
          INSERT INTO threads (id,"spaceId","botId","userId")
            SELECT p,'installation',p,p FROM unnest(ARRAY['M','departed']) p;
          INSERT INTO messages (id,"threadId",seq,role,blocks)
            SELECT p,p,1,'user','[{"kind":"text","text":"Existing invented history"}]'::jsonb FROM unnest(ARRAY['M','departed']) p;
          INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
            SELECT p,'installation',p,'everyone','full' FROM unnest(ARRAY['M','departed']) p;`);
          await old.query(
            "UPDATE threads SET \"historyCompactionSummary\"=CASE WHEN id='M' THEN 'Invented plaintext summary before installation' ELSE $1 END",
            [cipher],
          );
        } finally {
          await old.end();
        }
      },
    });
    const admin = new Client({ connectionString: database.migrationUrl });
    const restricted = new Client({ connectionString: database.runtimeUrl });
    await admin.connect();
    await restricted.connect();
    try {
      expect(
        (
          await admin.query(
            'SELECT "threadId","ownerUserId","isLegacy" FROM koala_chats ORDER BY "threadId" COLLATE "C"',
          )
        ).rows,
      ).toEqual([
        { threadId: "M", ownerUserId: "M", isLegacy: true },
        { threadId: "departed", ownerUserId: "T", isLegacy: true },
      ]);
      await restricted.query(
        "SELECT set_config('app.space_id','installation',false),set_config('app.user_id','L',false)",
      );
      expect(
        (await restricted.query('SELECT id FROM messages ORDER BY id COLLATE "C"')).rows,
      ).toEqual([{ id: "M" }, { id: "departed" }]);
      const migrations = new URL("../prisma/migrations/", import.meta.url);
      for (const name of readdirSync(migrations)
        .filter((name) => name.includes("_koala_chats_"))
        .sort())
        await admin.query(readFileSync(new URL(`${name}/migration.sql`, migrations), "utf8"));
      const summaries = (
        await admin.query(
          'SELECT "threadId",summary FROM koala_chats_summaries ORDER BY "threadId" COLLATE "C"',
        )
      ).rows;
      expect(summaries).toEqual([
        { threadId: "M", summary: "Invented plaintext summary before installation" },
        { threadId: "departed", summary: cipher },
      ]);
      expect(decryptText(dataKey, location, summaries[1].summary)).toBe(
        "Invented encrypted summary before installation",
      );
      expect(
        (await admin.query('SELECT id FROM threads WHERE "historyCompactionSummary" IS NOT NULL'))
          .rows,
      ).toEqual([]);
      expect(
        (
          await admin.query(
            "SELECT count(*)::int AS count FROM koala_chats_shares WHERE recipient='everyone'",
          )
        ).rows[0].count,
      ).toBe(2);
      expect(
        (await restricted.query('SELECT id FROM messages ORDER BY id COLLATE "C"')).rows,
      ).toEqual([{ id: "M" }, { id: "departed" }]);
    } finally {
      await restricted.end();
      await admin.end();
      await database.cleanup();
    }
  }, 120_000);
});
