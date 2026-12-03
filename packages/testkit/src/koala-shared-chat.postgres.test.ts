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
 * Koala fork, chat condivisa (21/11/2026): the owner asked Koala Manager for a chat shared with
 * the whole team and it created an agent instead. A real turn on the restricted PostgreSQL role,
 * with invented people and agents: the agent's create_shared_chat makes the app's own shared chat
 * or group chat, with the asking person's permissions.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56681";
type Person = { cookie: string; actor: Actor };

(available ? describe : describe.skip)("Koala shared chat created by the agent", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let admin: Person;
  let member: Person;
  let outsider: Person;
  let directory: string;
  const agents: Record<string, string> = {};
  const db = () => asSystem(handles.prisma);

  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const response = await handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: person.cookie,
        "x-rakazo-space-id": owner.actor.spaceId,
      },
      body: JSON.stringify({ json: input }),
    });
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
  /** The person opens a new chat with the agent and writes; the scripted turn runs to its end. */
  async function ask(person: Person, agent: string, text: string) {
    const { threadId } = await rpc<{ threadId: string }>(person, "koalaChats/create", {
      botId: agents[agent],
      clientNonce: randomUUID(),
    });
    const receipt = await rpc<{ runIds: string[] }>(person, "threads/send", {
      botId: agents[agent],
      threadId,
      text,
      clientNonce: randomUUID(),
    });
    await vi.waitFor(
      async () => {
        const runs = await db().run.findMany({ where: { id: { in: receipt.runIds } } });
        expect(runs.map((run) => run.status)).toEqual(receipt.runIds.map(() => "completed"));
      },
      { timeout: 20_000, interval: 100 },
    );
    const [done] = await db().event.findMany({
      where: { runId: { in: receipt.runIds }, type: "agent.tool.completed" },
      orderBy: { seq: "asc" },
    });
    const payload = done?.payload as { name?: string; outcome?: string } | undefined;
    expect(payload?.name).toBe("create_shared_chat");
    return payload?.outcome;
  }
  // Titles may be sealed with the space's key, so they are read through the app.
  const sharedChats = async (person: Person, title: string) =>
    (
      await rpc<{
        chats: Array<{ threadId: string; botId: string; title: string; owned: boolean }>;
      }>(person, "koalaChats/list", {})
    ).chats.filter((chat) => chat.owned && chat.title === title);
  const sharesOf = async (threadId: string) =>
    (
      await db().$queryRaw<Array<{ userId: string }>>`
        SELECT "userId" FROM koala_chats_shares WHERE "threadId"=${threadId}`
    )
      .map((row) => row.userId)
      .sort();
  const unread = async (threadId: string, person: Person) =>
    (
      await db().threadRead.findUnique({
        where: { threadId_userId: { threadId, userId: person.actor.userId } },
      })
    )?.unread ?? false;
  const groupNamed = (name: string) =>
    db().chatGroup.findMany({
      where: { spaceId: owner.actor.spaceId, name },
      include: { members: true, thread: true },
    });

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-shared-chat-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-shared-chat-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    admin = await signup("Gino Inventato");
    member = await signup("Ada Inventata");
    outsider = await signup("Zoe Esterna");
    await join(admin);
    await join(member);
    await db().$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${admin.actor.userId})`;
    for (const name of ["Coordinamento", "Grafica", "Archivio"]) {
      const bot = await rpc<{ id: string }>(owner, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      agents[name] = bot.id;
    }
    // Everyone in the company may use Coordinamento and Grafica; Archivio stays with the
    // owner and the administrators.
    for (const name of ["Coordinamento", "Grafica"])
      await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES (${`${agents[name]}-everyone`},${owner.actor.spaceId},${agents[name]},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("makes «crea una chat condivisa con tutto il team» a group chat of every agent that every person who can see them finds unread", async () => {
    expect(await ask(owner, "Coordinamento", "crea una chat condivisa con tutto il team")).toBe(
      "succeeded",
    );
    const [group, ...others] = await groupNamed("Tutto il team");
    expect(others).toEqual([]);
    expect(group?.members.map((row) => row.botId).sort()).toEqual(Object.values(agents).sort());
    const threadId = group!.thread!.id;
    const listed = async (person: Person) =>
      (await rpc<Array<{ id: string }>>(person, "groups/list")).some((row) => row.id === group!.id);
    expect(await listed(owner)).toBe(true);
    expect(await listed(admin)).toBe(true);
    expect(await unread(threadId, admin)).toBe(true);
    // Ada cannot see Archivio, so she neither sees the group nor is told about it.
    expect(await listed(member)).toBe(false);
    expect(await unread(threadId, member)).toBe(false);
    // Asking again does not make a second group.
    await ask(owner, "Coordinamento", "crea una chat condivisa con tutto il team");
    expect(await groupNamed("Tutto il team")).toHaveLength(1);
  });

  it("shares a new chat with the agent with the people named, as the Share sheet does", async () => {
    await ask(
      owner,
      "Coordinamento",
      "create a shared chat named Domande del sito with Gino Inventato, Ada Inventata",
    );
    const [chat, ...others] = await sharedChats(owner, "Domande del sito");
    expect(others).toEqual([]);
    expect(chat?.botId).toBe(agents.Coordinamento);
    expect(await sharesOf(chat!.threadId)).toEqual(
      [admin.actor.userId, member.actor.userId].sort(),
    );
    expect(await unread(chat!.threadId, member)).toBe(true);
    const memberList = await rpc<{ chats: Array<{ threadId: string; shared: boolean }> }>(
      member,
      "koalaChats/list",
      { botId: agents.Coordinamento },
    );
    expect(memberList.chats).toEqual(
      expect.arrayContaining([expect.objectContaining({ threadId: chat!.threadId, shared: true })]),
    );
    const outsiderView = await handles.app.request("/rpc/koalaChats/list", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: outsider.cookie,
        "x-rakazo-space-id": owner.actor.spaceId,
      },
      body: JSON.stringify({ json: { botId: agents.Coordinamento } }),
    });
    expect(outsiderView.status).toBeGreaterThanOrEqual(400);
  });

  it("creates nothing when the person may not invite someone, or a member asks for a group", async () => {
    const before = {
      chats: await db().$queryRaw<
        Array<{ count: number }>
      >`SELECT count(*)::int AS count FROM koala_chats WHERE "spaceId"=${owner.actor.spaceId}`,
      groups: await db().chatGroup.count({ where: { spaceId: owner.actor.spaceId } }),
    };
    // Ada cannot use Archivio: she cannot be invited to a chat with it, nor see a group with it.
    expect(
      await ask(
        owner,
        "Archivio",
        "create a shared chat named Archivio privato with Ada Inventata",
      ),
    ).toBe("error");
    expect(await sharedChats(owner, "Archivio privato")).toEqual([]);
    expect(
      await ask(
        owner,
        "Coordinamento",
        "create a shared chat named Progetto with Ada Inventata and agents Coordinamento, Archivio",
      ),
    ).toBe("error");
    expect(await groupNamed("Progetto")).toEqual([]);
    // Someone outside the space is nobody the owner can invite.
    expect(
      await ask(owner, "Coordinamento", "create a shared chat named Fuori with Zoe Esterna"),
    ).toBe("error");
    expect(await sharedChats(owner, "Fuori")).toEqual([]);
    // A member cannot create groups in the app, so neither can the agent acting for her.
    expect(
      await ask(
        member,
        "Coordinamento",
        "create a shared chat named Gruppo di Ada with Gino Inventato and agents Coordinamento, Grafica",
      ),
    ).toBe("error");
    expect(await groupNamed("Gruppo di Ada")).toEqual([]);
    const chats = await db().$queryRaw<
      Array<{ count: number }>
    >`SELECT count(*)::int AS count FROM koala_chats WHERE "spaceId"=${owner.actor.spaceId}`;
    // Only the four chats the requests were written in are new.
    expect(chats[0]!.count).toBe(before.chats[0]!.count + 4);
    expect(await db().chatGroup.count({ where: { spaceId: owner.actor.spaceId } })).toBe(
      before.groups,
    );
  });

  it("admits a named guest to exactly the intended multi-agent group", async () => {
    const guest = await signup("Elena Ospite");
    await join(guest);
    const office = await db().space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    expect(
      await db().member.updateMany({
        where: { organizationId: office.organizationId, userId: guest.actor.userId },
        data: { role: "guest" },
      }),
    ).toEqual({ count: 1 });
    const make = async (person: string) =>
      ask(
        owner,
        "Coordinamento",
        `create a shared chat named Lancio with ${person} and agents Coordinamento, Grafica`,
      );
    expect(await make("Ada Inventata")).toBe("succeeded");
    const [internal] = await groupNamed("Lancio");
    expect(internal?.thread).toBeTruthy();
    expect(await make("Elena Ospite")).toBe("succeeded");
    expect(await make("Elena Ospite")).toBe("succeeded");
    const groups = await groupNamed("Lancio");
    expect(groups).toHaveLength(2);
    const named = groups.find((group) => group.id !== internal!.id)!;
    const invitations = await db().$queryRaw<{ threadId: string; userId: string; basis: string }[]>`
      SELECT "threadId","userId",basis FROM koala_chat_guest_reviews WHERE "spaceId"=${office.id}
      AND "threadId"=ANY(${[internal!.thread!.id, named.thread!.id]}::text[])`;
    expect(invitations).toHaveLength(2);
    expect(invitations).toEqual(
      expect.arrayContaining([
        { threadId: internal!.thread!.id, userId: member.actor.userId, basis: "named" },
        { threadId: named.thread!.id, userId: guest.actor.userId, basis: "named" },
      ]),
    );
    expect(
      await db().member.findUniqueOrThrow({
        where: {
          organizationId_userId: {
            organizationId: office.organizationId,
            userId: guest.actor.userId,
          },
        },
        select: { role: true },
      }),
    ).toEqual({ role: "guest" });
    const visible = await rpc<{ id: string }[]>(guest, "groups/list");
    expect(visible.map((group) => group.id)).toContain(named.id);
    expect(visible.map((group) => group.id)).not.toContain(internal!.id);
    expect(await unread(named.thread!.id, guest)).toBe(true);
    expect(await unread(internal!.thread!.id, guest)).toBe(false);
  });

  it("lets a member share her own chat with a colleague who can use the agent", async () => {
    await ask(member, "Grafica", "create a shared chat named Bozze with Gino Inventato");
    const [chat] = await sharedChats(member, "Bozze");
    expect(chat?.botId).toBe(agents.Grafica);
    expect(await sharesOf(chat!.threadId)).toEqual([admin.actor.userId]);
  });
});
