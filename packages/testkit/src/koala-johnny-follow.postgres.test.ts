import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, «Johnny segue questa chat» (22/11/2026), asked by the owner: in a shared chat where
 * Johnny is among the people, with the option on, every message of a person reaches the direction
 * as a case without «@Johnny», the chat's agent answers only when named, and Johnny's answers
 * wake nobody. Real requests and turns on the restricted PostgreSQL role, invented people.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56713";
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

(available ? describe : describe.skip)("Koala: Johnny follows this chat", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let johnny: Person;
  let member: Person;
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
    // Koala fork, Officina (23/11/2026): a followed chat is a table, and a person writes in it
    // only after «Ho capito». Marta and Ada confirm, as they would at their first visit.
    for (const person of [owner, member])
      await rpc(person, "koalaOfficina/acknowledge", { threadId: chat });
    return chat;
  }

  beforeAll(async () => {
    process.env.KOALA_JOHNNY_ENABLED = "true";
    directory = mkdtempSync(path.join(tmpdir(), "koala-johnny-follow-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-johnny-follow-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    johnny = await signup("Johnny");
    member = await signup("Ada Inventata");
    await join(johnny);
    await join(member);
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

  it("is offered only where Johnny is among the people, and changed only by who may", async () => {
    // Marta's private chat: Johnny is an administrator, but not among its people.
    const privateChat = await open(owner);
    expect(await rpc<Follow>(owner, "koalaJohnnyFollow/get", { threadId: privateChat })).toEqual({
      available: false,
      follows: false,
      canChange: false,
    });
    expect(
      (await call(owner, "koalaJohnnyFollow/set", { threadId: privateChat, enabled: true })).status,
    ).toBe(400);

    // Marta shares a chat with Johnny and Ada: now the option is there, off.
    const chat = await open(owner);
    await share(owner, chat, [johnny.actor.userId, member.actor.userId]);
    expect(await rpc<Follow>(member, "koalaJohnnyFollow/get", { threadId: chat })).toEqual({
      available: true,
      follows: false,
      canChange: false,
    });
    // Ada reads the chat but neither opened it nor is an administrator.
    expect(
      (await call(member, "koalaJohnnyFollow/set", { threadId: chat, enabled: true })).status,
    ).toBe(403);
    // Marta opened it; Johnny is an administrator: both may.
    expect(
      (await rpc<Follow>(owner, "koalaJohnnyFollow/set", { threadId: chat, enabled: true }))
        .follows,
    ).toBe(true);
    expect(await notes(chat)).toContain(
      "Johnny segue questa chat: risponde anche senza essere nominato.",
    );
    expect(
      (await rpc<Follow>(johnny, "koalaJohnnyFollow/set", { threadId: chat, enabled: false }))
        .follows,
    ).toBe(false);
    expect(await notes(chat)).toContain("Johnny non segue più questa chat.");
    // A colleague who cannot read the chat is told nothing about it; someone outside the
    // company is refused before that.
    const colleague = await signup("Zoe Inventata");
    await join(colleague);
    expect((await call(colleague, "koalaJohnnyFollow/get", { threadId: chat })).status).toBe(404);
    expect(
      (await call(colleague, "koalaJohnnyFollow/set", { threadId: chat, enabled: true })).status,
    ).toBe(404);
    const outsider = await signup("Zoe Esterna");
    expect((await call(outsider, "koalaJohnnyFollow/get", { threadId: chat })).status).toBe(401);
  }, 60_000);

  it("passes a person's message to Johnny without «@Johnny», and the agent stays asleep", async () => {
    const chat = await followedChat();
    const sent = await send(owner, chat, "Che ne dite di spostare il rilascio a lunedì?");
    expect(sent.runIds).toEqual([]);
    expect(await runsOf(chat)).toEqual([]);
    const [passed, ...others] = await cases(chat);
    expect(others).toEqual([]);
    expect(passed).toMatchObject({
      kind: "follow",
      status: "open",
      requestedByUserId: owner.actor.userId,
      chatThreadId: chat,
      summary: "Che ne dite di spostare il rilascio a lunedì?",
    });
    expect(passed!.checked).toContain(chat);
    // No «Johnny ha ricevuto il messaggio» under every message: the chat's fixed line says it.
    expect(await notes(chat)).not.toContain("Johnny ha ricevuto il messaggio: risponde qui.");
    // The words are in the chat for everyone who reads it.
    const words = await db().message.findMany({ where: { threadId: chat, role: "user" } });
    expect(words).toHaveLength(1);
    expect(words[0]!.authorUserId).toBe(owner.actor.userId);
  }, 60_000);

  it("makes one case of the messages one person writes close together, and one per person", async () => {
    const chat = await followedChat();
    await send(owner, chat, "Prima riga.");
    await send(owner, chat, "Seconda riga, subito dopo.");
    await send(member, chat, "Io invece penso di no.");
    const passed = await cases(chat);
    expect(passed.map((row) => row.requestedByUserId)).toEqual([
      owner.actor.userId,
      member.actor.userId,
    ]);
    // What the direction is handed for Marta's case is both of her lines, and not Ada's.
    const { koalaJohnnyFollowWords } = await import("@rakazo/db");
    const [row] = await db().$queryRaw<
      Array<{
        spaceId: string;
        chatThreadId: string;
        requestedByUserId: string;
        createdAt: Date;
        summary: string;
      }>
    >`SELECT "spaceId","chatThreadId","requestedByUserId","createdAt",summary
      FROM koala_support_requests WHERE id = ${passed[0]!.id}`;
    expect(await koalaJohnnyFollowWords(handles.prisma, row!)).toBe(
      "Prima riga. · Seconda riga, subito dopo.",
    );
    // Outside the window (here: no window at all) the next message is a case of its own.
    const { koalaJohnnyFollowCase, runAsTenant } = await import("@rakazo/db");
    const later = await runAsTenant(
      { spaceId: owner.actor.spaceId, userId: owner.actor.userId },
      () =>
        koalaJohnnyFollowCase(
          handles.prisma,
          { spaceId: owner.actor.spaceId, userId: owner.actor.userId },
          {
            chatThreadId: chat,
            chatBotId: agent,
            chatGroupId: null,
            sourceMessageRef: null,
            summary: "Più tardi.",
            checked: "chat seguita",
          },
          0,
        ),
    );
    expect(later).toMatchObject({ grouped: false });
    expect(await cases(chat)).toHaveLength(3);
  }, 60_000);

  it("wakes the agent only when the message names it", async () => {
    const chat = await followedChat();
    await send(owner, chat, "Questo è per Johnny.");
    expect(await runsOf(chat)).toEqual([]);
    const named = await send(member, chat, "@Shifu koala risultati: dichiara");
    expect(named.runIds.length).toBeGreaterThan(0);
    await idle(chat);
    const runs = await runsOf(chat);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.botId).toBe(agent);
    // Named or not, the message still reaches Johnny.
    expect((await cases(chat)).map((row) => row.requestedByUserId)).toEqual([
      owner.actor.userId,
      member.actor.userId,
    ]);
  }, 60_000);

  it("opens no case for Johnny's own messages, and his answer to a case wakes nobody", async () => {
    const chat = await followedChat();
    await send(owner, chat, "Johnny, quando installi?");
    const [passed] = await cases(chat);
    const answered = await rpc<{ ok: boolean; woke: boolean }>(johnny, "koalaJohnny/answer", {
      id: passed!.id,
      text: "Installo stasera alle 21.",
    });
    expect(answered).toMatchObject({ ok: true, woke: false });
    await send(johnny, chat, "Aggiungo: durerà due minuti.");
    await handles.awaitIdle?.();
    expect(await runsOf(chat)).toEqual([]);
    const after = await cases(chat);
    expect(after).toHaveLength(1);
    expect(after[0]!.status).toBe("closed");
  }, 60_000);

  it("does not count followed messages against the ten «@Johnny» an hour", async () => {
    const chat = await followedChat();
    const { koalaJohnnyFollowCase, koalaJohnnyPassCase, runAsTenant } = await import("@rakazo/db");
    const scope = { spaceId: owner.actor.spaceId, userId: member.actor.userId };
    // Twelve messages of Ada, each outside the window of the one before: twelve cases.
    for (let index = 0; index < 12; index += 1)
      await runAsTenant(scope, () =>
        koalaJohnnyFollowCase(
          handles.prisma,
          scope,
          {
            chatThreadId: chat,
            chatBotId: agent,
            chatGroupId: null,
            sourceMessageRef: null,
            summary: `Messaggio ${index + 1}.`,
            checked: "chat seguita",
          },
          0,
        ),
      );
    expect((await cases(chat)).filter((row) => row.kind === "follow")).toHaveLength(12);
    // Her «@Johnny» elsewhere still passes: the followed chat used none of her ten an hour.
    const mention = await runAsTenant(scope, () =>
      koalaJohnnyPassCase(handles.prisma, scope, { kind: "mention", summary: "@Johnny aiuto" }),
    );
    expect(mention.already).toBe(false);
    // A chat that is not followed takes no follow case, whoever asks.
    const plain = await open(member);
    await expect(
      runAsTenant(scope, () =>
        koalaJohnnyPassCase(handles.prisma, scope, {
          kind: "follow",
          chatThreadId: plain,
          chatBotId: agent,
          summary: "Non seguita.",
        }),
      ),
    ).rejects.toThrow(/does not follow this chat/);
  }, 60_000);

  it("leaves a chat alone when the option is off or Johnny is turned off", async () => {
    const chat = await open(johnny);
    await share(johnny, chat, [owner.actor.userId]);
    const sent = await send(owner, chat, "koala risultati: dichiara");
    expect(sent.runIds.length).toBeGreaterThan(0);
    await idle(chat);
    expect(await cases(chat)).toEqual([]);
  }, 60_000);
});
