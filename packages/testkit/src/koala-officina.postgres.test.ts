import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { koalaJohnnyFollows } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, «Officina» (23/11/2026), asked by the owner: the chats Johnny follows are «tavoli»
 * with a section of their own, and a person is told once that Johnny reads them («Ho capito»),
 * on the server, before writing. Real requests on the restricted PostgreSQL role, invented people.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56719";
type Person = { cookie: string; actor: Actor };
type Follow = { available: boolean; follows: boolean; canChange: boolean };
type Case = {
  id: string;
  kind: string;
  status: string;
  summary: string;
  checked: string;
  requestedByUserId: string;
  chatThreadId: string;
};
type Table = { table: boolean; acknowledged: boolean };
type Overview = {
  canCreate: boolean;
  people: Array<{ id: string; name: string; johnny: boolean }>;
  enabled: boolean;
  tables: Array<{
    threadId: string;
    text: string;
    by: string;
    at: string | null;
    acknowledged: boolean;
  }>;
};
type Chats = { chats: Array<{ threadId: string; table?: boolean; title: string }> };

(available ? describe : describe.skip)("Koala: Officina, the tables Johnny follows", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let johnny: Person;
  let member: Person;
  /** In the company, at no table. */
  let outsider: Person;
  /** Of another company, in her own space. */
  let stranger: Person;
  let directory: string;
  let agent = "";
  const previous = process.env.KOALA_JOHNNY_ENABLED;
  const db = () => asSystem(handles.prisma);

  const call = (person: Person, route: string, input: unknown = {}) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: person.cookie,
        "x-rakazo-space-id": owner.actor.spaceId,
      },
      body: JSON.stringify({ json: input }),
    });
  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const response = await call(person, route, input);
    const result = (await response.json()) as { json: T };
    if (response.status >= 400)
      throw new Error(`${route} ${response.status}: ${JSON.stringify(result)}`);
    return result.json;
  }
  async function signup(name: string): Promise<Person> {
    const response = await handles.app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({
        email: `${randomUUID()}@koala.test`,
        password: "invented-password12",
        name,
      }),
    });
    expect(response.status).toBeLessThan(400);
    const cookie = sessionCookieHeader(response);
    const me = await handles.app.request("/rpc/me", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ json: {} }),
    });
    return { cookie, actor: ((await me.json()) as { json: Actor }).json };
  }
  async function join(person: Person) {
    const space = await db().space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    await db().member.create({
      data: {
        id: randomUUID(),
        organizationId: space.organizationId,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await db().spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId: person.actor.userId } },
      update: {},
      create: {
        id: randomUUID(),
        organizationId: space.organizationId,
        spaceId: space.id,
        userId: person.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
  }
  const open = async (person: Person) =>
    (
      await rpc<{ threadId: string }>(person, "koalaChats/create", {
        botId: agent,
        clientNonce: randomUUID(),
      })
    ).threadId;
  const share = (person: Person, threadId: string, userIds: string[]) =>
    rpc<{ chat: { version: number } }>(person, "koalaChats/sharing", { threadId }).then((view) =>
      rpc(person, "koalaChats/setSharing", {
        threadId,
        version: view.chat.version,
        recipients: userIds.map((id) => ({ kind: "user", id })),
      }),
    );
  const send = (person: Person, threadId: string, text: string) =>
    rpc<{ runIds: string[]; personCallOnly?: boolean }>(person, "threads/send", {
      botId: agent,
      threadId,
      text,
      clientNonce: randomUUID(),
    });
  const cases = (threadId: string) =>
    db().$queryRaw<Case[]>`SELECT id, kind, status, summary, checked, "requestedByUserId",
      "chatThreadId" FROM koala_support_requests WHERE "chatThreadId" = ${threadId}
      ORDER BY "createdAt"`;
  const runsOf = (threadId: string) => db().run.findMany({ where: { threadId } });
  const idle = async (threadId: string) => {
    await vi.waitFor(
      async () => {
        const runs = await runsOf(threadId);
        expect(runs.filter((run) => run.status !== "completed")).toEqual([]);
      },
      { timeout: 20_000, interval: 100 },
    );
    await handles.awaitIdle?.();
  };
  const notes = async (threadId: string) =>
    (await db().message.findMany({ where: { threadId, role: "system" }, orderBy: { seq: "asc" } }))
      .flatMap((message) => message.blocks as Array<{ kind: string; text?: string }>)
      .filter((block) => block.kind === "meta")
      .map((block) => block.text);
  /** A chat Johnny opened and shared with Marta and Ada, as the owner's chat with the direction. */
  async function followedChat() {
    const chat = await open(johnny);
    await share(johnny, chat, [owner.actor.userId, member.actor.userId]);
    expect(
      await rpc<Follow>(johnny, "koalaJohnnyFollow/set", { threadId: chat, enabled: true }),
    ).toEqual({ available: true, follows: true, canChange: true });
    return chat;
  }

  beforeAll(async () => {
    process.env.KOALA_JOHNNY_ENABLED = "true";
    directory = mkdtempSync(path.join(tmpdir(), "koala-officina-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-officina-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    outsider = await signup("Bruno Inventato");
    stranger = await signup("Carla Estranea");
    johnny = await signup("Johnny");
    member = await signup("Ada Inventata");
    await join(johnny);
    await join(member);
    await join(outsider);
    // Johnny is an administrator of the company and the account the direction writes with.
    await db().$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${johnny.actor.userId})`;
    await db().$executeRaw`INSERT INTO koala_support_people ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${johnny.actor.userId})`;
    const bot = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Shifu",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
    agent = bot.id;
    await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
      VALUES (${`${bot.id}-everyone`},${owner.actor.spaceId},${bot.id},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
    if (previous === undefined) delete process.env.KOALA_JOHNNY_ENABLED;
    else process.env.KOALA_JOHNNY_ENABLED = previous;
  });

  const newTable = (person: Person, title: string, people: string[]) =>
    rpc<{ threadId: string; botId: string }>(person, "koalaOfficina/create", {
      title,
      botId: agent,
      people,
    });
  const overview = (person: Person) => rpc<Overview>(person, "koalaOfficina/overview");
  const table = (person: Person, threadId: string) =>
    rpc<Table>(person, "koalaOfficina/chat", { threadId });
  const noticesOf = (threadId: string) =>
    db().$queryRaw<Array<{ userId: string; source: string }>>`
      SELECT "userId", source FROM koala_officina_notices WHERE "threadId" = ${threadId} ORDER BY "userId"`;

  it("«Nuovo tavolo»: a shared chat with Johnny among its people, followed from the start", async () => {
    // Ada, a company person, makes a table with Marta. Johnny is added without being chosen.
    const made = await newTable(member, "Problemi dell'app", [owner.actor.userId]);
    expect(made.botId).toBe(agent);
    expect(await rpc<Follow>(member, "koalaJohnnyFollow/get", { threadId: made.threadId })).toEqual(
      {
        available: true,
        follows: true,
        canChange: true,
      },
    );
    expect(await notes(made.threadId)).toEqual([
      "Johnny segue questa chat: risponde anche senza essere nominato.",
    ]);
    // Who made it knows what it is: no sheet for her.
    expect(await table(member, made.threadId)).toEqual({ table: true, acknowledged: true });
    expect(await noticesOf(made.threadId)).toEqual([
      { userId: member.actor.userId, source: "creator" },
    ]);
    // Marta and Johnny see it among their tables; the chat list marks it.
    for (const person of [member, owner, johnny])
      expect((await overview(person)).tables.map((row) => row.threadId)).toContain(made.threadId);
    const listed = (await rpc<Chats>(owner, "koalaChats/list")).chats.find(
      (chat) => chat.threadId === made.threadId,
    );
    expect(listed).toMatchObject({ table: true, title: "Problemi dell'app" });
  });

  it("offers the company's people for a new table, with Johnny's account marked", async () => {
    const seen = await overview(member);
    expect(seen.enabled).toBe(true);
    expect(seen.canCreate).toBe(true);
    // Everyone of the company but the person herself; Johnny is told apart, the web adds him.
    expect(seen.people).toEqual([
      { id: outsider.actor.userId, name: "Bruno Inventato", johnny: false },
      { id: johnny.actor.userId, name: "Johnny", johnny: true },
      { id: owner.actor.userId, name: "Marta Inventata", johnny: false },
    ]);
    expect(seen.people.map((person) => person.id)).not.toContain(stranger.actor.userId);
  });

  it("is not seen by a person who is not at the table, nor from another space", async () => {
    const made = await newTable(member, "Fatture inventate", [owner.actor.userId]);
    // Bruno is in the company and at no table.
    expect((await overview(outsider)).tables).toEqual([]);
    expect(
      (await rpc<Chats>(outsider, "koalaChats/list")).chats.map((chat) => chat.threadId),
    ).not.toContain(made.threadId);
    expect(
      (await call(outsider, "koalaOfficina/chat", { threadId: made.threadId })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await call(outsider, "koalaOfficina/acknowledge", { threadId: made.threadId })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(await noticesOf(made.threadId)).toHaveLength(1);
    // Carla, in her own space: no Officina there, and the table's id opens nothing.
    const hers = (route: string, input: unknown) =>
      handles.app.request(`/rpc/${route}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: stranger.cookie,
          "x-rakazo-space-id": stranger.actor.spaceId,
        },
        body: JSON.stringify({ json: input }),
      });
    const mine = (await (await hers("koalaOfficina/overview", {})).json()) as { json: Overview };
    expect(mine.json).toEqual({ enabled: false, tables: [], canCreate: false, people: [] });
    expect(
      (await hers("koalaOfficina/chat", { threadId: made.threadId })).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await hers("koalaOfficina/create", { title: "Tavolo altrui", botId: agent, people: [] }))
        .status,
    ).toBeGreaterThanOrEqual(400);
  });

  it("«Ho capito»: asked once per person and table, kept on the server, needed before writing", async () => {
    const made = await newTable(member, "Nuove idee", [owner.actor.userId]);
    // Marta was invited: she has not been told yet, and cannot write.
    expect(await table(owner, made.threadId)).toEqual({ table: true, acknowledged: false });
    expect(
      (await overview(owner)).tables.find((row) => row.threadId === made.threadId)?.acknowledged,
    ).toBe(false);
    const refused = await call(owner, "threads/send", {
      botId: agent,
      threadId: made.threadId,
      text: "Prima di confermare",
      clientNonce: randomUUID(),
    });
    expect(refused.status).toBe(403);
    expect(await db().message.count({ where: { threadId: made.threadId, role: "user" } })).toBe(0);
    // She confirms; a second confirmation changes nothing.
    expect(
      await rpc<Table>(owner, "koalaOfficina/acknowledge", { threadId: made.threadId }),
    ).toEqual({ table: true, acknowledged: true });
    expect(
      await rpc<Table>(owner, "koalaOfficina/acknowledge", { threadId: made.threadId }),
    ).toEqual({ table: true, acknowledged: true });
    expect(
      (await noticesOf(made.threadId)).filter((row) => row.userId === owner.actor.userId),
    ).toEqual([{ userId: owner.actor.userId, source: "person" }]);
    // On another phone it is the same answer: the server remembers.
    expect(await table(owner, made.threadId)).toEqual({ table: true, acknowledged: true });
    await send(owner, made.threadId, "Il tasto Invia non risponde");
    await idle(made.threadId);
    expect(await cases(made.threadId)).toMatchObject([
      { kind: "follow", requestedByUserId: owner.actor.userId },
    ]);
    // The last message is what the sidebar shows, with who said it.
    expect(
      (await overview(member)).tables.find((row) => row.threadId === made.threadId),
    ).toMatchObject({
      text: "Il tasto Invia non risponde",
      by: "Marta Inventata",
      acknowledged: true,
    });
    // Johnny's own account needs no telling, and has no row.
    expect(await table(johnny, made.threadId)).toEqual({ table: true, acknowledged: true });
    await send(johnny, made.threadId, "Ricevuto, guardo");
    expect((await noticesOf(made.threadId)).map((row) => row.userId)).not.toContain(
      johnny.actor.userId,
    );
  });

  it("a chat becomes a table, or a normal chat again, with the old switch", async () => {
    const chat = await open(owner);
    await share(owner, chat, [johnny.actor.userId, member.actor.userId]);
    expect(await table(member, chat)).toEqual({ table: false, acknowledged: false });
    const flag = async () =>
      (await rpc<Chats>(member, "koalaChats/list")).chats.find((row) => row.threadId === chat)
        ?.table;
    expect(await flag()).toBe(false);
    await send(member, chat, "Una chat normale: si scrive senza conferme");
    await idle(chat);
    await rpc<Follow>(owner, "koalaJohnnyFollow/set", { threadId: chat, enabled: true });
    expect(await flag()).toBe(true);
    // Marta turned it on: she knows. Ada is asked at her first visit.
    expect(await table(owner, chat)).toEqual({ table: true, acknowledged: true });
    expect(await noticesOf(chat)).toEqual([{ userId: owner.actor.userId, source: "creator" }]);
    expect(await table(member, chat)).toEqual({ table: true, acknowledged: false });
    expect((await overview(member)).tables.map((row) => row.threadId)).toContain(chat);
    expect(
      (
        await call(member, "threads/send", {
          botId: agent,
          threadId: chat,
          text: "Ora è un tavolo",
          clientNonce: randomUUID(),
        })
      ).status,
    ).toBe(403);
    await rpc<Follow>(owner, "koalaJohnnyFollow/set", { threadId: chat, enabled: false });
    expect(await flag()).toBe(false);
    expect((await overview(member)).tables.map((row) => row.threadId)).not.toContain(chat);
    await send(member, chat, "Di nuovo una chat normale");
  });

  it("uses one rule for «is a table» in the list and in the sending of a message", async () => {
    const same = async (threadId: string, expected: boolean) => {
      const [row] = await db().$queryRaw<
        Array<{ table: boolean }>
      >`SELECT koala_officina_table(${threadId}) AS "table"`;
      expect(row!.table).toBe(expected);
      expect(await koalaJohnnyFollows(handles.prisma, owner.actor.spaceId, threadId)).toBe(
        expected,
      );
    };
    const chat = await open(owner);
    await same(chat, false);
    await share(owner, chat, [member.actor.userId]);
    await same(chat, false);
    await share(owner, chat, [member.actor.userId, johnny.actor.userId]);
    await same(chat, false);
    await rpc<Follow>(owner, "koalaJohnnyFollow/set", { threadId: chat, enabled: true });
    await same(chat, true);
    // Johnny is taken away from the chat: the row stays, the chat is no longer followed.
    await share(owner, chat, [member.actor.userId]);
    await same(chat, false);
    await same(randomUUID(), false);
  });

  it("counts as told whoever wrote in a followed chat before, or turned the option on (the update's own statements)", async () => {
    const chat = await followedChat();
    // Before the update there were no confirmations: Marta wrote under the capsule, Ada never did.
    await db().$executeRaw`DELETE FROM koala_officina_notices WHERE "threadId" = ${chat}`;
    await db()
      .$executeRaw`INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","createdAt")
      VALUES (${randomUUID()},${chat},9001,'user','[]'::jsonb,${owner.actor.userId},CURRENT_TIMESTAMP + interval '1 second')`;
    const migration = readFileSync(
      new URL(
        "../../db/prisma/migrations/29990132000000_koala_officina/migration.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const backfill = migration
      .slice(migration.indexOf("INSERT INTO koala_officina_notices"), migration.indexOf("COMMIT;"))
      .split(";")
      .map((statement) => statement.trim())
      .filter((statement) => statement.startsWith("INSERT"));
    expect(backfill).toHaveLength(2);
    for (const statement of backfill) await db().$executeRawUnsafe(statement);
    const told = (await noticesOf(chat)).map((row) => row.userId).sort();
    // Johnny turned it on, Marta wrote: both are told. Ada is asked at her first visit.
    expect(told).toEqual([johnny.actor.userId, owner.actor.userId].sort());
    expect((await noticesOf(chat)).every((row) => row.source === "before")).toBe(true);
    expect(await table(owner, chat)).toEqual({ table: true, acknowledged: true });
    expect(await table(member, chat)).toEqual({ table: true, acknowledged: false });
    // Run again, they add nothing.
    for (const statement of backfill) await db().$executeRawUnsafe(statement);
    expect(await noticesOf(chat)).toHaveLength(2);
  });
});
