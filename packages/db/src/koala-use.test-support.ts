import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createDb } from "./database/client.js";
import { runAsSystem } from "./database/row-security.js";
import { seedKoalaCompanyModel } from "./koala-access-fixtures.test-support.js";
import { createIsolatedKoalaDatabase } from "./koala-access-isolated-database.test-support.js";

/** Real PostgreSQL identities and conversations shared by the origin-isolation suites. */
export async function createKoalaUseFixture() {
  const database = await createIsolatedKoalaDatabase();
  const owner = new Client({ connectionString: database.migrationUrl });
  const app = new Client({ connectionString: database.runtimeUrl });
  await owner.connect();
  await app.connect();
  const runtime = createDb(database.runtimeUrl);
  const db = runtime.prisma;
  const prefix = `use-${randomUUID()}`;
  const id = (key: string) => `${prefix}-${key}`;
  const people = ["T", "A", "M", "N", "L", "H", "X"];
  for (const person of people) {
    await owner.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$2,$3,now())', [
      id(person),
      person,
      `${id(person)}@example.test`,
    ]);
  }
  for (const space of ["space", "other"]) {
    await owner.query(
      'INSERT INTO organization (id,name,slug,"createdAt") VALUES ($1,$1,$1,now())',
      [id(space)],
    );
    await owner.query('INSERT INTO spaces (id,"organizationId",name) VALUES ($1,$1,$1)', [
      id(space),
    ]);
  }
  for (const person of people) {
    const space = id(person === "X" ? "other" : "space");
    const role = person === "T" ? "owner" : "member";
    await owner.query(
      'INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES ($1,$2,$3,$4,now())',
      [id(`member-${person}`), space, id(person), role],
    );
    await owner.query(
      'INSERT INTO space_members (id,"spaceId","organizationId","userId",role,"createdAt") VALUES ($1,$2,$2,$3,$4,now())',
      [id(`space-member-${person}`), space, id(person), role],
    );
  }
  await owner.query('INSERT INTO koala_company_admins ("spaceId","userId") VALUES ($1,$2)', [
    id("space"),
    id("A"),
  ]);
  await owner.query(
    'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Koala test agent\',\'blue\',now())',
    [id("bot"), id("space"), id("T")],
  );
  for (const person of ["M", "N", "L", "H"]) {
    const level = person === "H" ? "hidden" : person === "L" ? "limited" : "full";
    const boundaries =
      level === "limited"
        ? JSON.stringify({
            mode: "respond",
            email: false,
            files: false,
            computer: false,
            instructions: false,
            memory: true,
            activity: true,
          })
        : null;
    await owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries") VALUES ($1,$2,$3,\'user\',$4,$5,$6)',
      [id(`grant-${person}`), id("space"), id("bot"), id(person), level, boundaries],
    );
  }
  await owner.query('DELETE FROM koala_access_privacy_history WHERE "spaceId"=$1', [id("space")]);
  await owner.query(
    'INSERT INTO koala_access_privacy_history (id,"spaceId",policy,"changedByUserId","changedByName","createdAt") VALUES ($1,$2,\'owner_and_admins\',$3,\'T\',now()-interval \'1 day\')',
    [id("oversight"), id("space"), id("T")],
  );
  for (const [chat, person] of [
    ["primary", "T"],
    ["private", "M"],
    ["other-m", "M"],
    ["other-n", "N"],
    ["other-t", "T"],
    ["other-a", "A"],
  ]) {
    const primary = chat === "primary";
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,$5)',
      [id(chat!), id("space"), id("bot"), id(person!), primary],
    );
    if (!primary)
      await owner.query(
        'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title) VALUES ($1,$2,$3,$4,$5,\'personal\',$6)',
        [id(chat!), id("space"), id("bot"), id(person!), person, `Chat ${chat}`],
      );
  }
  const makeRun = async (key: string, person: string, chat: string, trigger = "user") => {
    const source = trigger === "user" ? id(`message-${key}`) : null;
    if (source)
      await owner.query(
        'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId") VALUES ($1,$2,1,\'user\',\'[{"kind":"text","text":"Invented request"}]\',$3,$4)',
        [source, id(chat), id(person), id("bot")],
      );
    await owner.query(
      'INSERT INTO tasks (id,"spaceId","botId","threadId","userId",prompt,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,\'Invented request\',\'completed\',now())',
      [id(`task-${key}`), id("space"), id("bot"), id(chat), id(person)],
    );
    await owner.query(
      'INSERT INTO runs (id,"spaceId","botId","threadId","userId","taskId","sourceMessageId",status,trigger,"updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,\'completed\',$8,now())',
      [id(key), id("space"), id("bot"), id(chat), id(person), id(`task-${key}`), source, trigger],
    );
    return {
      id: id(key),
      spaceId: id("space"),
      botId: id("bot"),
      threadId: id(chat),
      userId: id(person),
      sourceMessageId: source,
      trigger,
    };
  };
  const runs = {
    M: await makeRun("run-m", "M", "private"),
    M2: await makeRun("run-m2", "M", "other-m"),
    N: await makeRun("run-n", "N", "other-n"),
    T: await makeRun("run-t", "T", "other-t"),
    A: await makeRun("run-a", "A", "other-a"),
    automatic: await makeRun("run-automatic", "M", "primary", "routine"),
  };
  for (const person of ["T", "A"]) {
    const [access] = await runAsSystem(
      "verify invented oversight-only fixture",
      () => db.$queryRaw<Array<{ full_history: boolean }>>`
      SELECT full_history FROM koala_chats_access_rows(${id(person)}) WHERE thread_id=${id("private")}`,
    );
    if (access?.full_history !== false)
      throw new Error("Fixture must grant oversight without full chat readership");
  }
  return {
    id,
    db,
    owner,
    app,
    database,
    runs,
    async share(person: string) {
      await owner.query(
        'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,\'user\',$4)',
        [id(`share-${person}`), id("space"), id("private"), id(person)],
      );
    },
    async revoke(person: string) {
      await owner.query("DELETE FROM koala_chats_shares WHERE id=$1", [id(`share-${person}`)]);
    },
    async cleanup() {
      await db.$disconnect();
      await runtime.pool.end();
      await app.end();
      await owner.end();
      await database.drop();
    },
  };
}

/** Named synthetic company assignment. Works for every current fixture reader and only the specified agents. */
export async function connectKoalaWriterTestModel(
  fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>,
  bots = ["bot"],
) {
  const modelId = "modello-finto";
  const { db, id } = fixture;
  const connectionId = await seedKoalaCompanyModel(db, {
    spaceId: id("space"),
    botId: id(bots[0]!),
    people: ["T", "A", "M", "N", "L", "H"].map(id),
    provider: "prova",
    modelId,
  });
  for (const agent of bots.slice(1))
    await fixture.owner.query(
      `INSERT INTO koala_level_grants VALUES ($1,'model',koala_model_resource($2,$3),'agent',$4)`,
      [id("space"), connectionId, modelId, id(agent)],
    );
  return { connectionId, modelId };
}
export async function connectKoalaTestModel(
  owner: { query: (text: string, values?: unknown[]) => Promise<unknown> },
  userId: string,
) {
  await owner.query(
    `INSERT INTO user_model_credentials (id, "userId", provider, label, "secretId", "updatedAt")
     VALUES ($1, $2, 'prova', 'Modello di prova', 'prova-nessun-segreto', now())
     ON CONFLICT (id) DO NOTHING`,
    [`prova-modello-${userId}`, userId],
  );
}
