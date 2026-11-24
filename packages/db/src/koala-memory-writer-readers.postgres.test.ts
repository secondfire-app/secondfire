import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsSystem } from "./database/row-security.js";
import { koalaWriterChat } from "./koala-memory-writer-readers.js";
import { createKoalaUseFixture } from "./koala-use.test-support.js";
import { koalaUseNarrowAudience } from "./koala-use-origin.js";

/**
 * Koala fork, scrittore unico, fase 1: who reads each kind of chat, on a real database with the
 * restricted role. In the fixture T owns the space, A administers it; M and N have the agent in
 * full, L limited with the activity, H hidden; X belongs to another space.
 */
const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;

suite("Koala memory writer: who reads a chat", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const people = (...keys: string[]) => keys.map((key) => fixture.id(key)).sort();
  const everyone = () => people("T", "A", "M", "N", "L", "H");
  const chat = (thread: string, space = "space") =>
    runAsSystem("read who reads a chat for the memory writer", () =>
      koalaWriterChat(fixture.db, { spaceId: fixture.id(space), threadId: fixture.id(thread) }),
    );
  const readers = async (thread: string) => (await chat(thread))?.readers;

  async function agent(key: string, name: string, everyoneLevel?: "full") {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,$4,\'green\',now())',
      [id(key), id("space"), id("T"), name],
    );
    if (everyoneLevel)
      await owner.query(
        'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level,"ownBoundaries") VALUES ($1,$2,$3,\'everyone\',$4,NULL)',
        [id(`grant-${key}`), id("space"), id(key), everyoneLevel],
      );
  }
  async function personalChat(key: string, person: string, bot = "bot") {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id(key), id("space"), id(bot), id(person)],
    );
    await owner.query(
      'INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind,title) VALUES ($1,$2,$3,$4,$5,\'personal\',$6)',
      [id(key), id("space"), id(bot), id(person), person, `Chat ${key}`],
    );
  }
  async function share(key: string, recipient: "everyone" | "user", person?: string) {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,$4,$5)',
      [
        id(`share-${key}-${person ?? "all"}`),
        id("space"),
        id(key),
        recipient,
        person ? id(person) : null,
      ],
    );
  }
  async function group(key: string, name: string, bots: string[]) {
    const { id, owner } = fixture;
    await owner.query(
      'INSERT INTO chat_groups (id,"spaceId","userId",name,"updatedAt") VALUES ($1,$2,$3,$4,now())',
      [id(key), id("space"), id("T"), name],
    );
    for (const bot of bots)
      await owner.query('INSERT INTO chat_group_members (id,"groupId","botId") VALUES ($1,$2,$3)', [
        id(`${key}-${bot}`),
        id(key),
        id(bot),
      ]);
    await owner.query(
      'INSERT INTO threads (id,"spaceId","groupId","userId","isPrimary") VALUES ($1,$2,$3,$4,false)',
      [id(`${key}-thread`), id("space"), id(key), id("T")],
    );
  }

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    await agent("bot-all", "Agent of everyone", "full");
    await fixture.owner.query(
      'INSERT INTO threads (id,"spaceId","botId","userId","isPrimary") VALUES ($1,$2,$3,$4,true)',
      [fixture.id("primary-all"), fixture.id("space"), fixture.id("bot-all"), fixture.id("T")],
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("a private chat: its owner, and nobody who only oversees it", async () => {
    const found = await chat("private");
    expect(found).toMatchObject({ kind: "chat", botId: fixture.id("bot") });
    expect(found?.readers).toEqual(people("M"));
    // T and A may open it by the space's oversight rule, but do not read its whole history.
    expect(found?.members).toEqual(everyone());
    expect(found?.agentReaders).toEqual(people("T", "A", "M", "N", "L"));
  });

  it("a chat shared with one person: the two of them, until the sharing ends", async () => {
    await fixture.share("N");
    expect(await readers("private")).toEqual(people("M", "N"));
    await fixture.revoke("N");
    expect(await readers("private")).toEqual(people("M"));
  });

  it("a chat shared with a person who has the agent hidden: that person does not read it", async () => {
    await personalChat("with-hidden", "M");
    await share("with-hidden", "user", "H");
    await share("with-hidden", "user", "L");
    expect(await readers("with-hidden")).toEqual(people("M", "L"));
  });

  it("a chat shared with everyone: everyone who can use its agent", async () => {
    await personalChat("for-all-few", "M");
    await share("for-all-few", "everyone");
    expect(await readers("for-all-few")).toEqual(people("T", "A", "M", "N", "L"));
    await personalChat("for-all", "M", "bot-all");
    await share("for-all", "everyone");
    expect(await readers("for-all")).toEqual(everyone());
  });

  it("a person who left a shared chat no longer reads it", async () => {
    await personalChat("left", "M", "bot-all");
    await share("left", "everyone");
    await fixture.owner.query(
      'INSERT INTO koala_chats_exits ("threadId","userId","spaceId") VALUES ($1,$2,$3)',
      [fixture.id("left"), fixture.id("N"), fixture.id("space")],
    );
    expect(await readers("left")).toEqual(people("T", "A", "M", "L", "H"));
  });

  it("the activity chat of an agent: who may read its activity", async () => {
    const few = await chat("primary");
    expect(few?.kind).toBe("attivita");
    expect(few?.readers).toEqual(people("T", "A", "M", "N", "L"));
    const all = await chat("primary-all");
    expect(all?.readers).toEqual(everyone());
    expect(all?.agentReaders).toEqual(everyone());
  });

  it("a group chat such as «Tutto il team»: who can use every agent in it", async () => {
    await group("team", "Tutto il team", ["bot", "bot-all"]);
    const mixed = await chat("team-thread");
    expect(mixed).toMatchObject({ kind: "altra", botId: null, agentReaders: [] });
    expect(mixed?.readers).toEqual(people("T", "A", "M", "N", "L"));
    await group("open-team", "Open team", ["bot-all"]);
    expect(await readers("open-team-thread")).toEqual(everyone());
  });

  it("a routine changes nothing: its turns are read by who reads the chat they are in", async () => {
    // The fixture's unattended run is a routine of M in the activity chat.
    expect(fixture.runs.automatic.trigger).toBe("routine");
    expect(await readers("primary")).toEqual(people("T", "A", "M", "N", "L"));
  });

  it("a chat Johnny follows is read by the same people as before", async () => {
    const before = await readers("private");
    await fixture.owner.query(
      'INSERT INTO koala_johnny_follows ("threadId","spaceId","enabledByUserId") VALUES ($1,$2,$3)',
      [fixture.id("private"), fixture.id("space"), fixture.id("M")],
    );
    expect(await readers("private")).toEqual(before);
    expect(before).toEqual(people("M"));
  });

  it("a deleted chat is read by nobody", async () => {
    await personalChat("gone", "M");
    await fixture.owner.query('UPDATE koala_chats SET "deletedAt"=now() WHERE "threadId"=$1', [
      fixture.id("gone"),
    ]);
    expect(await readers("gone")).toEqual([]);
  });

  it("the accountant's chat is not a chat the writer can be pointed at", async () => {
    // It lives in its own table, with no thread: there is nothing to queue and nothing to read.
    const columns = await fixture.owner.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='koala_practice_messages'",
    );
    const names = columns.rows.map((row: { column_name: string }) => row.column_name);
    expect(names).toContain("practiceId");
    expect(names).not.toContain("threadId");
    expect(await chat("no-such-thread")).toBeNull();
  });

  it("never answers across spaces", async () => {
    expect(await chat("private", "other")).toBeNull();
    expect((await chat("private"))?.members).not.toContain(fixture.id("X"));
  });

  it("agrees with the approval rule: a chat is narrow when a member does not read it", async () => {
    for (const run of [fixture.runs.M, fixture.runs.automatic]) {
      const context = { spaceId: run.spaceId, userId: run.userId, runId: run.id };
      const [narrow, found] = await runAsSystem("compare the two measures", async () => [
        await koalaUseNarrowAudience(fixture.db, context),
        await koalaWriterChat(fixture.db, { spaceId: run.spaceId, threadId: run.threadId }),
      ]);
      expect(narrow).toBe(found!.readers.length < found!.members.length);
    }
  });
});
