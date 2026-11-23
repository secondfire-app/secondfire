import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor, KoalaJohnnyChatStatus } from "@rakazo/contracts";
import { koalaJohnnyPhase } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026), asked by the owner: whoever reads a chat
 * sees whether Johnny got the message, whether the bridge handed it to the direction, and the
 * direction's note. Real requests on the restricted PostgreSQL role, invented people and agents.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56719";
type Person = { cookie: string; actor: Actor };
type Read = { status: KoalaJohnnyChatStatus | null; now: string };
type Case = {
  id: string;
  kind: string;
  status: string;
  deliveredAt: Date | null;
  lastActivityAt: Date | null;
  statusNote: string | null;
};

(available ? describe : describe.skip)("Koala: the state of Johnny shows in the chat", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let johnny: Person;
  let member: Person;
  let colleague: Person;
  let directory: string;
  let agent = "";
  const previous = process.env.KOALA_JOHNNY_ENABLED;
  const db = () => asSystem(handles.prisma);

  const call = (person: Person, route: string, input: unknown = {}, space = owner.actor.spaceId) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: person.cookie,
        "x-rakazo-space-id": space,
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
    rpc<{ runIds: string[] }>(person, "threads/send", {
      botId: agent,
      threadId,
      text,
      clientNonce: randomUUID(),
    });
  const cases = (threadId: string) =>
    db().$queryRaw<Case[]>`SELECT id, kind, status, "deliveredAt", "lastActivityAt", "statusNote"
      FROM koala_support_requests WHERE "chatThreadId" = ${threadId} ORDER BY "createdAt"`;
  const read = (person: Person, threadId: string) =>
    rpc<Read>(person, "koalaJohnnyStatus/get", { threadId });
  /** The phase a reader's screen shows, on the server's clock. */
  const phase = async (person: Person, threadId: string) => {
    const { status, now } = await read(person, threadId);
    return status ? koalaJohnnyPhase(status, Date.parse(now)).phase : null;
  };
  /** The live events that told the chat its case changed. */
  const announced = async (threadId: string) =>
    (
      await db().event.findMany({
        where: { threadId, type: "thread.meta" },
        orderBy: { seq: "asc" },
      })
    )
      .map((event) => (event.payload as Record<string, unknown>).koalaJohnnyStatus)
      .filter(Boolean);
  const bridge = async (connected: boolean) => {
    const { koalaJohnnyBridgeGone, koalaJohnnyBridgeSeen } = await import("@rakazo/db");
    const scope = { spaceId: owner.actor.spaceId, userId: johnny.actor.userId };
    if (connected) await koalaJohnnyBridgeSeen(handles.prisma, scope, "collegamento-inventato");
    else await koalaJohnnyBridgeGone(handles.prisma, scope, "collegamento-inventato");
  };
  /** Ada's own chat with the agent, and her «@Johnny» in it: one open case. */
  async function called(person: Person = member) {
    const chat = await open(person);
    await send(person, chat, "@Johnny il PDF allegato non si apre, dice errore 404");
    await handles.awaitIdle?.();
    const [passed, ...others] = await cases(chat);
    expect(others).toEqual([]);
    expect(passed).toMatchObject({ kind: "mention", status: "open", deliveredAt: null });
    return { chat, id: passed!.id };
  }

  beforeAll(async () => {
    process.env.KOALA_JOHNNY_ENABLED = "true";
    directory = mkdtempSync(path.join(tmpdir(), "koala-johnny-status-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-johnny-status-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    johnny = await signup("Johnny");
    member = await signup("Ada Inventata");
    colleague = await signup("Zoe Inventata");
    await join(johnny);
    await join(member);
    await join(colleague);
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

  it("shows nothing in a chat where nobody called Johnny", async () => {
    const chat = await open(member);
    expect((await read(member, chat)).status).toBeNull();
  }, 60_000);

  it("says «received» after «@Johnny» while the bridge is connected, and tells the chat", async () => {
    await bridge(true);
    const { chat, id } = await called();
    const { status, now } = await read(member, chat);
    expect(status).toMatchObject({
      caseId: id,
      deliveredAt: null,
      lastActivityAt: null,
      note: null,
      bridgeConnected: true,
    });
    // The bridge has 60 seconds from the case to confirm.
    expect(Date.parse(status!.confirmBy) - Date.parse(status!.createdAt)).toBe(60_000);
    expect(koalaJohnnyPhase(status!, Date.parse(now)).phase).toBe("received");
    expect(await announced(chat)).toEqual([id]);
    // Ritocco del 22/11/2026: no fixed note in the chat any more; the state line says it.
    expect(await db().message.count({ where: { threadId: chat, role: "system" } })).toBe(0);
  }, 60_000);

  it("tells the chat's agent that a call to Johnny is open, only while it is", async () => {
    await bridge(true);
    const { koalaJohnnyChatHasOpenCall } = await import("@rakazo/db");
    const asked = (chat: string) =>
      koalaJohnnyChatHasOpenCall(handles.prisma, owner.actor.spaceId, chat);
    const quiet = await open(colleague);
    expect(await asked(quiet)).toBe(false);
    const { chat, id } = await called(colleague);
    expect(await asked(chat)).toBe(true);
    // Not from another company, whatever the chat.
    const other = await signup("Titolare Lontano");
    expect(await koalaJohnnyChatHasOpenCall(handles.prisma, other.actor.spaceId, chat)).toBe(false);
    await rpc(johnny, "koalaJohnny/settle", { id });
    expect(await asked(chat)).toBe(false);
  }, 60_000);

  it("says «not connected» when the bridge is not connected, never «working»", async () => {
    await bridge(false);
    const { chat } = await called();
    expect((await read(member, chat)).status).toMatchObject({
      bridgeConnected: false,
      deliveredAt: null,
    });
    expect(await phase(member, chat)).toBe("offline");
    // A beat older than 45 seconds is a bridge that left without saying so.
    await db().$executeRaw`UPDATE koala_support_people
      SET "bridgeSeenAt" = CURRENT_TIMESTAMP - interval '50 seconds', "bridgeConnection" = 'vecchio'
      WHERE "spaceId" = ${owner.actor.spaceId} AND "userId" = ${johnny.actor.userId}`;
    expect(await phase(member, chat)).toBe("offline");
    // The bridge comes back: the case waits its confirmation again, then it is handed over.
    await bridge(true);
    expect(await phase(member, chat)).toBe("received");
  }, 60_000);

  it("passes to «working» only when Johnny's account confirms the hand-over", async () => {
    await bridge(true);
    const { chat, id } = await called();
    const delivered = await rpc<{ ok: boolean; deliveredAt: string }>(
      johnny,
      "koalaJohnny/delivered",
      { id },
    );
    expect(delivered.ok).toBe(true);
    const { status, now } = await read(member, chat);
    expect(status).toMatchObject({ caseId: id, deliveredAt: delivered.deliveredAt, note: null });
    expect(koalaJohnnyPhase(status!, Date.parse(now)).phase).toBe("working");
    // Confirming again keeps the first moment and tells the chat nothing new.
    const again = await rpc<{ deliveredAt: string }>(johnny, "koalaJohnny/delivered", { id });
    expect(again.deliveredAt).toBe(delivered.deliveredAt);
    expect(await announced(chat)).toEqual([id, id]);
    // Handed over, the case no longer depends on the bridge staying connected.
    await bridge(false);
    expect(await phase(member, chat)).toBe("working");
  }, 60_000);

  it("shows the direction's note, cleaned, without a message and without waking anyone", async () => {
    await bridge(true);
    const { chat, id } = await called(colleague);
    await rpc(johnny, "koalaJohnny/delivered", { id });
    const before = {
      messages: await db().message.count({ where: { threadId: chat } }),
      runs: await db().run.count({ where: { threadId: chat } }),
    };
    const saved = await rpc<{ note: string }>(johnny, "koalaJohnny/note", {
      id,
      note: "  sto guardando\nla schermata‮\u0007  ",
    });
    expect(saved.note).toBe("sto guardando la schermata");
    const { status, now } = await read(colleague, chat);
    expect(status).toMatchObject({ note: "sto guardando la schermata" });
    expect(status!.lastActivityAt).not.toBeNull();
    expect(koalaJohnnyPhase(status!, Date.parse(now)).phase).toBe("note");
    expect(await db().message.count({ where: { threadId: chat } })).toBe(before.messages);
    expect(await db().run.count({ where: { threadId: chat } })).toBe(before.runs);
    // A long note is cut to 80 characters; an unreadable one is refused.
    const long = await rpc<{ note: string }>(johnny, "koalaJohnny/note", {
      id,
      note: "parola ".repeat(50),
    });
    expect([...long.note]).toHaveLength(80);
    expect((await call(johnny, "koalaJohnny/note", { id, note: "​​" })).status).toBe(400);
    expect(await announced(chat)).toEqual([id, id, id, id]);
  }, 60_000);

  it("takes a note as the proof of the hand-over when the bridge never confirmed", async () => {
    await bridge(false);
    const { chat, id } = await called(colleague);
    await rpc(johnny, "koalaJohnny/note", { id, note: "ricevuto a mano, ci guardo" });
    const [row] = await cases(chat);
    expect(row!.deliveredAt).not.toBeNull();
    expect(await phase(colleague, chat)).toBe("note");
  }, 60_000);

  it("lets only Johnny's account change the state", async () => {
    await bridge(true);
    const { chat, id } = await called();
    // Marta owns the company but is not Johnny; Ada wrote the case; Zoe is a colleague.
    expect((await call(owner, "koalaJohnny/delivered", { id })).status).toBe(403);
    expect((await call(owner, "koalaJohnny/note", { id, note: "finta" })).status).toBe(403);
    for (const person of [member, colleague]) {
      expect((await call(person, "koalaJohnny/delivered", { id })).status).toBe(403);
      expect((await call(person, "koalaJohnny/note", { id, note: "finta" })).status).toBe(403);
    }
    // The database says the same without the API, for the owner and for the person who asked.
    const { runAsTenant } = await import("@rakazo/db");
    const asOwner = { spaceId: owner.actor.spaceId, userId: owner.actor.userId };
    await expect(
      runAsTenant(
        asOwner,
        () =>
          handles.prisma.$executeRaw`UPDATE koala_support_requests
          SET "deliveredAt" = CURRENT_TIMESTAMP WHERE id = ${id}`,
      ),
    ).rejects.toThrow(/only Johnny's account changes the state/);
    const asMember = { spaceId: owner.actor.spaceId, userId: member.actor.userId };
    expect(
      await runAsTenant(
        asMember,
        () =>
          handles.prisma.$executeRaw`UPDATE koala_support_requests
          SET "statusNote" = 'finta', "deliveredAt" = CURRENT_TIMESTAMP WHERE id = ${id}`,
      ),
    ).toBe(0);
    expect((await cases(chat))[0]).toMatchObject({ deliveredAt: null, statusNote: null });
    expect(await phase(member, chat)).toBe("received");
    // Nor does anyone but the system say the bridge is connected.
    await bridge(false);
    await expect(
      runAsTenant(
        asMember,
        () =>
          handles.prisma.$executeRaw`UPDATE koala_support_people
          SET "bridgeSeenAt" = CURRENT_TIMESTAMP WHERE "spaceId" = ${owner.actor.spaceId}`,
      ),
    ).resolves.toBe(0);
    expect(await phase(member, chat)).toBe("offline");
  }, 60_000);

  it("is read only by who can read the chat", async () => {
    await bridge(true);
    const { chat, id } = await called();
    await rpc(johnny, "koalaJohnny/delivered", { id });
    // Ada's private chat: she reads the state, a colleague is told nothing about the chat.
    expect((await read(member, chat)).status?.caseId).toBe(id);
    expect((await call(colleague, "koalaJohnnyStatus/get", { threadId: chat })).status).toBe(404);
    // Shared with Zoe, she sees the same line.
    await share(member, chat, [colleague.actor.userId]);
    expect((await read(colleague, chat)).status?.caseId).toBe(id);
    // Someone outside the company is refused before that; a chat that does not exist is not found.
    const outsider = await signup("Zoe Esterna");
    expect((await call(outsider, "koalaJohnnyStatus/get", { threadId: chat })).status).toBe(401);
    expect((await call(member, "koalaJohnnyStatus/get", { threadId: "missing" })).status).toBe(404);
  }, 60_000);

  it("keeps another company out: its people read nothing, its Johnny changes nothing", async () => {
    await bridge(true);
    const { chat, id } = await called();
    // Another company with its own owner, who acts as its Johnny.
    const other = await signup("Titolare Altrove");
    await asSystem(handles.prisma).$executeRaw`INSERT INTO koala_support_people ("spaceId","userId")
      VALUES (${other.actor.spaceId},${other.actor.userId})`;
    const elsewhere = (route: string, input: unknown) =>
      call(other, route, input, other.actor.spaceId);
    expect((await elsewhere("koalaJohnnyStatus/get", { threadId: chat })).status).toBe(404);
    expect((await elsewhere("koalaJohnny/delivered", { id })).status).toBe(404);
    expect((await elsewhere("koalaJohnny/note", { id, note: "da fuori" })).status).toBe(404);
    // Asking for this company's space with the other company's session is refused outright.
    expect((await call(other, "koalaJohnnyStatus/get", { threadId: chat })).status).toBe(401);
    expect((await cases(chat))[0]).toMatchObject({ deliveredAt: null, statusNote: null });
    // The other company's bridge being connected says nothing about this one.
    await bridge(false);
    const { koalaJohnnyBridgeConnected, koalaJohnnyBridgeSeen } = await import("@rakazo/db");
    await koalaJohnnyBridgeSeen(
      handles.prisma,
      { spaceId: other.actor.spaceId, userId: other.actor.userId },
      "collegamento-altrove",
    );
    expect(await koalaJohnnyBridgeConnected(handles.prisma, other.actor.spaceId)).toBe(true);
    expect(await koalaJohnnyBridgeConnected(handles.prisma, owner.actor.spaceId)).toBe(false);
    expect(await phase(member, chat)).toBe("offline");
  }, 60_000);

  it("removes the line when Johnny answers, and a closed case takes no state", async () => {
    await bridge(true);
    const { chat, id } = await called();
    await rpc(johnny, "koalaJohnny/delivered", { id });
    await rpc(johnny, "koalaJohnny/note", { id, note: "provo ad aprire il file" });
    await rpc(johnny, "koalaJohnny/answer", { id, text: "Il file era stato spostato: riprova." });
    await handles.awaitIdle?.();
    expect((await read(member, chat)).status).toBeNull();
    expect((await announced(chat)).at(-1)).toBe(id);
    expect((await call(johnny, "koalaJohnny/delivered", { id })).status).toBe(200);
    expect((await call(johnny, "koalaJohnny/note", { id, note: "tardi" })).status).toBe(409);
    expect((await cases(chat))[0]).toMatchObject({
      status: "closed",
      statusNote: "provo ad aprire il file",
    });
  }, 60_000);

  it("closes a case that needs no answer without a message, and the line leaves", async () => {
    await bridge(true);
    const { chat, id } = await called(owner);
    await rpc(johnny, "koalaJohnny/delivered", { id });
    const messages = await db().message.count({ where: { threadId: chat } });
    // Only Johnny's account settles a case.
    expect((await call(owner, "koalaJohnny/settle", { id })).status).toBe(403);
    expect((await call(member, "koalaJohnny/settle", { id })).status).toBe(403);
    expect(await rpc<{ ok: boolean }>(johnny, "koalaJohnny/settle", { id })).toEqual({ ok: true });
    expect((await read(owner, chat)).status).toBeNull();
    expect(await db().message.count({ where: { threadId: chat } })).toBe(messages);
    expect((await cases(chat))[0]).toMatchObject({ status: "closed" });
    expect((await announced(chat)).at(-1)).toBe(id);
    expect((await call(johnny, "koalaJohnny/settle", { id })).status).toBe(409);
  }, 60_000);

  it("shows one line per chat: the state of the latest case", async () => {
    await bridge(true);
    const chat = await open(johnny);
    await share(johnny, chat, [owner.actor.userId, member.actor.userId]);
    await rpc(johnny, "koalaJohnnyFollow/set", { threadId: chat, enabled: true });
    // Koala fork, Officina (23/11/2026): a followed chat is a table; Marta and Ada confirm
    // «Ho capito», as they would at their first visit.
    for (const person of [owner, member])
      await rpc(person, "koalaOfficina/acknowledge", { threadId: chat });
    // A followed chat: Marta's message is a case without «@Johnny», with its window to wait.
    await send(owner, chat, "Che ne dite di spostare il rilascio a lunedì?");
    const [first] = await cases(chat);
    expect(first).toMatchObject({ kind: "follow", status: "open" });
    const one = await read(member, chat);
    expect(one.status?.caseId).toBe(first!.id);
    expect(Date.parse(one.status!.confirmBy) - Date.parse(one.status!.createdAt)).toBe(85_000);
    await rpc(johnny, "koalaJohnny/delivered", { id: first!.id });
    await rpc(johnny, "koalaJohnny/note", { id: first!.id, note: "guardo il calendario" });
    // Ada writes too: her case is the latest, and the line is about it.
    await send(member, chat, "Per me va bene.");
    const [, second] = await cases(chat);
    expect(second).toMatchObject({ kind: "follow", status: "open" });
    const two = await read(owner, chat);
    expect(two.status).toMatchObject({ caseId: second!.id, note: null, deliveredAt: null });
    // Johnny answers the latest: no line, even with the older case still open.
    await rpc(johnny, "koalaJohnny/answer", { id: second!.id, text: "Allora lunedì." });
    expect((await read(owner, chat)).status).toBeNull();
    expect((await cases(chat))[0]!.status).toBe("open");
  }, 60_000);

  it("shows the same line when an agent calls Johnny", async () => {
    await bridge(true);
    const chat = await open(member);
    const { koalaJohnnyAnnounceStatus, koalaJohnnyPassCase, runAsTenant } = await import(
      "@rakazo/db"
    );
    // The agent's tool passes the case in the name of the person whose turn it is.
    const scope = { spaceId: owner.actor.spaceId, userId: member.actor.userId };
    const passed = await runAsTenant(scope, () =>
      koalaJohnnyPassCase(handles.prisma, scope, {
        kind: "agent",
        callerBotId: agent,
        chatThreadId: chat,
        chatBotId: agent,
        summary: "Il computer non parte.",
        checked: "chat di Shifu",
      }),
    );
    const told = await koalaJohnnyAnnounceStatus(handles.prisma, owner.actor.spaceId, passed.id);
    expect(told?.threadId).toBe(chat);
    expect(await announced(chat)).toEqual([passed.id]);
    expect(await phase(member, chat)).toBe("received");
    await rpc(johnny, "koalaJohnny/delivered", { id: passed.id });
    expect(await phase(member, chat)).toBe("working");
  }, 60_000);

  it("marks the bridge connected while Johnny's live stream is open, and gone when it ends", async () => {
    await bridge(false);
    const { koalaJohnnyBridgeConnected } = await import("@rakazo/db");
    expect(await koalaJohnnyBridgeConnected(handles.prisma, owner.actor.spaceId)).toBe(false);
    const abort = new AbortController();
    const response = await handles.app.request("/rpc/koalaJohnny/subscribe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        origin,
        cookie: johnny.cookie,
        "x-rakazo-space-id": owner.actor.spaceId,
      },
      body: JSON.stringify({ json: {} }),
      signal: abort.signal,
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    // Reading the stream drives it: its first frames are the open cases, then it stays open.
    let frames = "";
    const pump = (async () => {
      const decoder = new TextDecoder();
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) return;
          frames += decoder.decode(next.value, { stream: true });
        }
      } catch {
        // Aborted below.
      }
    })();
    // Ritocco del 22/11/2026: the bridge's stream beats every 5 seconds and says so, so the
    // bridge notices a restart of the API in 15 seconds instead of 45.
    await expect
      .poll(() => frames, { timeout: 20_000, interval: 200 })
      .toContain('"type":"heartbeat","everyMs":5000');
    await expect
      .poll(() => koalaJohnnyBridgeConnected(handles.prisma, owner.actor.spaceId), {
        timeout: 15_000,
        interval: 100,
      })
      .toBe(true);
    abort.abort();
    await reader.cancel().catch(() => undefined);
    await pump;
    await expect
      .poll(() => koalaJohnnyBridgeConnected(handles.prisma, owner.actor.spaceId), {
        timeout: 15_000,
        interval: 100,
      })
      .toBe(false);
  }, 60_000);
});
