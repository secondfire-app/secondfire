import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";

// Replaying historical access policies must never change the schema used by other tests.
const suite =
  process.env.VERIFY_DATABASE && process.env.DATABASE_MIGRATION_URL ? describe : describe.skip;
suite("Koala effective access (PostgreSQL runtime role)", () => {
  let database: Awaited<ReturnType<typeof createIsolatedKoalaDatabase>> | undefined;
  let owner: Client;
  let app: Client;
  const prefix = `access-${randomUUID()}`;
  const id = (name: string) => `${prefix}-${name}`;
  const bounds = (overrides: Record<string, unknown> = {}) => ({
    mode: "respond",
    email: false,
    files: false,
    computer: false,
    instructions: false,
    memory: false,
    activity: true,
    ...overrides,
  });
  const grant = async (
    key: string,
    recipient: string,
    target: string | null,
    level: string,
    boundaries: unknown = null,
  ) => {
    await owner.query(
      `INSERT INTO koala_access_grants
      (id,"spaceId","botId",recipient,"teamId","userId",level,"ownBoundaries")
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id(key),
        id("space"),
        id("legal"),
        recipient,
        recipient === "team" ? id(target!) : null,
        recipient === "user" ? id(target!) : null,
        level,
        boundaries === null ? null : JSON.stringify(boundaries),
      ],
    );
  };
  const access = async (person: string, bot = "legal") => {
    await app.query(
      `SELECT set_config('app.space_id',$1,false),
      set_config('app.user_id',$2,false)`,
      [id("space"), id(person)],
    );
    const result = await app.query("SELECT koala_effective_bot_access($1) AS access", [id(bot)]);
    return result.rows[0].access;
  };
  beforeAll(async () => {
    database = await createIsolatedKoalaDatabase();
    owner = new Client({ connectionString: database.migrationUrl });
    app = new Client({ connectionString: database.runtimeUrl });
    await owner.connect();
    await app.connect();
  }, 120_000);
  beforeEach(async () => {
    await owner.query("DELETE FROM organization WHERE id IN ($1,$2)", [id("space"), id("other")]);
    await owner.query('DELETE FROM "user" WHERE id LIKE $1', [`${prefix}-%`]);
    for (const person of ["T", "A", "R", "B", "C", "D", "E", "X", "K"]) {
      await owner.query(`INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$2,$3,now())`, [
        id(person),
        person,
        `${id(person)}@example.test`,
      ]);
    }
    for (const space of ["space", "other"]) {
      await owner.query(
        `INSERT INTO organization (id,name,slug,"createdAt") VALUES ($1,$1,$1,now())`,
        [id(space)],
      );
      await owner.query(`INSERT INTO spaces (id,"organizationId",name) VALUES ($1,$1,$1)`, [
        id(space),
      ]);
    }
    for (const person of ["T", "A", "R", "B", "C", "D", "E", "X"]) {
      const space = id(person === "X" ? "other" : "space");
      await owner.query(
        `INSERT INTO member (id,"organizationId","userId",role,"createdAt")
        VALUES ($1,$2,$3,$4,now())`,
        [id(`member-${person}`), space, id(person), person === "T" ? "owner" : "member"],
      );
      await owner.query(
        `INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt")
        VALUES ($1,$2,$2,$3,$4,now())`,
        [id(`sm-${person}`), space, id(person), person === "T" ? "owner" : "member"],
      );
    }
    await owner.query(
      `INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
      VALUES ($1,$2,$3,'Legale','blue',now()), ($4,$2,$3,'Nuovo','blue',now())`,
      [id("legal"), id("space"), id("T"), id("new")],
    );
    await owner.query(`INSERT INTO koala_company_admins ("spaceId","userId") VALUES ($1,$2)`, [
      id("space"),
      id("A"),
    ]);
    for (const team of ["sales", "warehouse"]) {
      await owner.query(`INSERT INTO koala_access_teams (id,"spaceId",name) VALUES ($1,$2,$3)`, [
        id(team),
        id("space"),
        team,
      ]);
    }
    for (const [team, person] of [
      ["sales", "R"],
      ["sales", "B"],
      ["sales", "D"],
      ["warehouse", "C"],
      ["warehouse", "D"],
    ]) {
      await owner.query(
        `INSERT INTO koala_access_team_members ("spaceId","teamId","userId","isLeader")
        VALUES ($1,$2,$3,$4)`,
        [id("space"), id(team!), id(person!), person === "R"],
      );
    }
    await grant("sales-grant", "team", "sales", "limited", bounds());
    await grant("warehouse-grant", "team", "warehouse", "hidden");
    await grant("B-grant", "user", "B", "full");
    await grant(
      "C-grant",
      "user",
      "C",
      "limited",
      bounds({ mode: "act", files: true, activity: false }),
    );
  });
  afterAll(async () => {
    try {
      await Promise.all([app?.end(), owner?.end()]);
    } finally {
      await database?.drop();
    }
  });

  it.each(["T", "A", "B"])("gives %s full access", async (person) => {
    expect(await access(person)).toMatchObject({
      level: "full",
      boundaries: {
        mode: "act",
        email: true,
        files: true,
        computer: true,
        instructions: true,
        memory: true,
        activity: true,
      },
    });
  });
  it.each(["R", "D"])("gives %s the open team's boundaries", async (person) => {
    expect(await access(person)).toMatchObject({ level: "limited", boundaries: bounds() });
  });
  it("lets C's personal boundaries override a hidden team", async () => {
    const result = await access("C");
    expect(result).toMatchObject({
      level: "limited",
      boundaries: bounds({ mode: "act", files: true, activity: false }),
    });
    expect(result.sources.map((source: { id: string }) => source.id)).toEqual([id("C-grant")]);
  });
  it.each(["E", "X", "K"])(
    "hides the agent from %s exactly like a nonexistent agent",
    async (person) => {
      expect(await access(person)).toEqual(await access(person, "missing"));
      expect((await access(person)).level).toBe("hidden");
    },
  );
  it("creates no implicit company grant for a new agent", async () => {
    expect((await access("B", "new")).level).toBe("hidden");
    expect((await access("T", "new")).level).toBe("full");
    expect((await access("A", "new")).level).toBe("full");
  });
  it("uses everyone only below personal rows and matching team rows, including hidden", async () => {
    await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [id("C-grant")]);
    await grant("everyone", "everyone", null, "limited", bounds({ memory: true, activity: false }));
    expect((await access("C")).level).toBe("hidden");
    expect(await access("E")).toMatchObject({
      level: "limited",
      boundaries: bounds({ memory: true, activity: false }),
    });
    expect(await access("D")).toMatchObject({ level: "limited", boundaries: bounds() });
    await owner.query("DELETE FROM koala_access_grants WHERE id=$1", [id("everyone")]);
    expect((await access("E")).level).toBe("hidden");
  });
  it("unions all team faculties and returns their provenance, but never unions a personal row", async () => {
    const second = bounds({ mode: "act", files: true, memory: true, activity: false });
    await owner.query(
      "UPDATE koala_access_grants SET level='limited',\"ownBoundaries\"=$2 WHERE id=$1",
      [id("warehouse-grant"), JSON.stringify(second)],
    );
    const result = await access("D");
    expect(result).toMatchObject({ level: "limited", boundaries: { ...second, activity: true } });
    expect(result.sources.map((source: { id: string }) => source.id).sort()).toEqual(
      [id("sales-grant"), id("warehouse-grant")].sort(),
    );
    await grant("D-grant", "user", "D", "limited", bounds({ instructions: true }));
    expect(await access("D")).toMatchObject({
      level: "limited",
      boundaries: bounds({ instructions: true }),
    });
    await owner.query(
      "UPDATE koala_access_grants SET level='hidden',\"ownBoundaries\"=NULL WHERE id=$1",
      [id("D-grant")],
    );
    expect((await access("D")).level).toBe("hidden");
  });
  it("lets full absorb every other team grant", async () => {
    await owner.query("UPDATE koala_access_grants SET level='full' WHERE id=$1", [
      id("warehouse-grant"),
    ]);
    expect((await access("D")).level).toBe("full");
  });
  it("does not let an application caller impersonate another user in the central function", async () => {
    await access("E");
    const result = await app.query("SELECT koala_effective_bot_access($1,$2) AS access", [
      id("legal"),
      id("T"),
    ]);
    expect(result.rows[0].access.level).toBe("hidden");
  });
  it("applies team removal and company administrator demotion on the next read", async () => {
    await owner.query('DELETE FROM koala_access_team_members WHERE "userId"=$1', [id("R")]);
    expect((await access("R")).level).toBe("hidden");
    await owner.query('DELETE FROM koala_company_admins WHERE "userId"=$1', [id("A")]);
    expect((await access("A")).level).toBe("hidden");
  });
  it("cascades grants and team memberships with a departing space member or deleted team", async () => {
    await owner.query('DELETE FROM space_members WHERE "spaceId"=$1 AND "userId"=$2', [
      id("space"),
      id("C"),
    ]);
    expect(
      (await owner.query('SELECT id FROM koala_access_grants WHERE "userId"=$1', [id("C")])).rows,
    ).toEqual([]);
    expect(
      (
        await owner.query('SELECT "userId" FROM koala_access_team_members WHERE "userId"=$1', [
          id("C"),
        ])
      ).rows,
    ).toEqual([]);
    await owner.query("DELETE FROM koala_access_teams WHERE id=$1", [id("sales")]);
    expect((await access("R")).level).toBe("hidden");
  });
  it("rejects foreign team members and grants", async () => {
    await expect(
      owner.query(
        `INSERT INTO koala_access_team_members ("spaceId","teamId","userId") VALUES ($1,$2,$3)`,
        [id("space"), id("sales"), id("X")],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(grant("X-grant", "user", "X", "full")).rejects.toMatchObject({ code: "23503" });
  });
  it("requires email and files whenever computer access is granted", async () => {
    await expect(
      grant(
        "invalid",
        "user",
        "E",
        "limited",
        bounds({ mode: "act", computer: true, files: true }),
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await grant(
      "valid",
      "user",
      "E",
      "limited",
      bounds({ mode: "act", computer: true, files: true, email: true }),
    );
    expect((await access("E")).boundaries.computer).toBe(true);
  });
  it("only lets the owner append privacy decisions and creates a notice for every member", async () => {
    const write = (key: string) =>
      app.query(
        `INSERT INTO koala_access_privacy_history
      (id,"spaceId",policy,"changedByUserId","changedByName") VALUES ($1,$2,'owner',$3,'T')`,
        [id(key), id("space"), id("T")],
      );
    await access("A");
    await expect(write("history-denied")).rejects.toMatchObject({ code: "42501" });
    await access("T");
    await write("history-one");
    await write("history-two");
    expect(
      (
        await owner.query('SELECT id FROM koala_access_privacy_history WHERE "spaceId"=$1', [
          id("space"),
        ])
      ).rowCount,
    ).toBe(2);
    expect(
      (await owner.query('SELECT id FROM koala_access_notices WHERE "spaceId"=$1', [id("space")]))
        .rowCount,
    ).toBe(14);
    await expect(
      owner.query("UPDATE koala_access_privacy_history SET policy='nobody' WHERE id=$1", [
        id("history-one"),
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      owner.query("DELETE FROM koala_access_privacy_history WHERE id=$1", [id("history-one")]),
    ).rejects.toMatchObject({ code: "23514" });
    await access("E");
    expect((await app.query("SELECT id FROM koala_access_notices")).rowCount).toBe(2);
  });
  it("rejects deleting a saved boundary in use and applies changes to all references", async () => {
    await owner.query(
      `INSERT INTO koala_access_boundaries (id,"spaceId",name,boundaries) VALUES ($1,$2,'Consultazione',$3)`,
      [id("preset"), id("space"), JSON.stringify(bounds())],
    );
    await owner.query(
      'UPDATE koala_access_grants SET "boundaryId"=$1,"ownBoundaries"=NULL WHERE id=$2',
      [id("preset"), id("sales-grant")],
    );
    await expect(
      owner.query("DELETE FROM koala_access_boundaries WHERE id=$1", [id("preset")]),
    ).rejects.toMatchObject({ code: "23503" });
    await owner.query("UPDATE koala_access_boundaries SET boundaries=$1 WHERE id=$2", [
      JSON.stringify(bounds({ memory: true })),
      id("preset"),
    ]);
    expect((await access("R")).boundaries.memory).toBe(true);
    expect((await access("D")).boundaries.memory).toBe(true);
  });
  it("replays the additive migrations without granting access to agents created afterwards", async () => {
    const root = new URL("../prisma/migrations/", import.meta.url);
    for (const name of readdirSync(root)
      .filter((name) => name.startsWith("2999") && name.includes("koala_access_"))
      .sort()) {
      await owner.query(readFileSync(new URL(`${name}/migration.sql`, root), "utf8"));
    }
    expect((await access("E", "new")).level).toBe("hidden");
    expect((await access("B", "new")).level).toBe("hidden");
  });
  it("backfills current and receipt-proven historical memory folders idempotently", async () => {
    await owner.query('DELETE FROM koala_access_memory_folders WHERE "spaceId"=$1', [id("space")]);
    await owner.query(
      `INSERT INTO koala_memory_receipts (id,"spaceId",path,"botId","botName","toolName") VALUES
      ($1,$2,'Storico/fact.md',$3,'Storico','write'),($4,$2,'Company/fact.md',$3,'Legale','write')`,
      [id("old-name"), id("space"), id("legal"), id("shared-receipt")],
    );
    const migration = readFileSync(
      new URL(
        "../prisma/migrations/29990112030000_koala_access_memory_folder_backfill/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await owner.query(migration);
    await owner.query(migration);
    const rows = await owner.query(
      'SELECT folder FROM koala_access_memory_folders WHERE "spaceId"=$1 AND "agentKey"=$2 ORDER BY folder',
      [id("space"), id("legal")],
    );
    expect(rows.rows.map((row) => row.folder)).toEqual(["legale", "storico"]);
    await access("R");
    expect(
      (
        await app.query('SELECT folder FROM koala_access_memory_folders WHERE "spaceId"=$1', [
          id("space"),
        ])
      ).rows,
    ).toEqual([]);
    await access("A");
    expect(
      (
        await app.query(
          'SELECT folder FROM koala_access_memory_folders WHERE "spaceId"=$1 AND "agentKey"=$2 ORDER BY folder',
          [id("space"), id("legal")],
        )
      ).rows,
    ).toEqual(rows.rows);
    await expect(
      owner.query(
        'INSERT INTO koala_access_memory_folders ("spaceId",folder,"agentKey","botId") VALUES ($1,\'foreign\',$2,$2)',
        [id("other"), id("legal")],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });
  it("preserves old agents at installation and only runs the backfill once", async () => {
    // This suite owns a disposable database. Reset only the fork's installation marker,
    // then restore it by running the real migration, never by mocking its SQL.
    const migration = readFileSync(
      new URL(
        "../prisma/migrations/29990108020000_koala_access_existing_agents/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await owner.query("DELETE FROM koala_access_installation");
    await owner.query(migration);
    expect((await access("E", "new")).level).toBe("full");
    await owner.query(
      `INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt")
      VALUES ($1,$2,$3,'Dopo','blue',now())`,
      [id("after"), id("space"), id("T")],
    );
    await owner.query(migration);
    expect((await access("E", "after")).level).toBe("hidden");
  });
});
