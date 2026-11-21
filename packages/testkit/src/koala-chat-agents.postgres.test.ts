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
 * Koala fork, agenti nella chat (21/11/2026), decision of the owner: «fagliela fare a Legale»
 * written in a private chat adds Legale to that chat and hands it the request there. Real turns on
 * the restricted PostgreSQL role, with invented people and agents.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56683";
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
  /** A new chat of the person with the agent. */
  const open = async (person: Person, agent: string) =>
    (
      await rpc<{ threadId: string }>(person, "koalaChats/create", {
        botId: agents[agent],
        clientNonce: randomUUID(),
      })
    ).threadId;
  /** The person writes in the chat; every turn it starts, and the ones those hand to, end. */
  async function say(person: Person, agent: string, threadId: string, text: string) {
    const before = new Date();
    const receipt = await rpc<{ runIds: string[] }>(person, "threads/send", {
      botId: agents[agent],
      threadId,
      text,
      clientNonce: randomUUID(),
    });
    await vi.waitFor(
      async () => {
        const runs = await db().run.findMany({ where: { threadId, createdAt: { gte: before } } });
        expect(runs.length).toBeGreaterThan(0);
        expect(runs.map((run) => run.status).filter((status) => status !== "completed")).toEqual(
          [],
        );
      },
      { timeout: 20_000, interval: 100 },
    );
    const done = await db().event.findMany({
      where: { runId: { in: receipt.runIds }, type: "agent.tool.completed" },
      orderBy: { seq: "asc" },
    });
    return (done[0]?.payload as { outcome?: string } | undefined)?.outcome;
  }
  const added = async (threadId: string) =>
    (
      await db().$queryRaw<Array<{ botId: string }>>`
        SELECT "botId" FROM koala_chats_agents WHERE "threadId"=${threadId} ORDER BY "botId"`
    ).map((row) => row.botId);
  const notes = async (threadId: string) =>
    (await db().message.findMany({ where: { threadId, role: "system" }, orderBy: { seq: "asc" } }))
      .flatMap((message) => message.blocks as Array<{ kind: string; text?: string }>)
      .filter((block) => block.kind === "meta")
      .map((block) => block.text);
  const outcomeOf = async (threadId: string, agent: string, tool: string) => {
    const runs = await db().run.findMany({ where: { threadId, botId: agents[agent] } });
    const events = await db().event.findMany({
      where: { runId: { in: runs.map((run) => run.id) }, type: "agent.tool.completed" },
    });
    return events
      .map((event) => event.payload as { name?: string; outcome?: string })
      .filter((payload) => payload.name === tool)
      .map((payload) => payload.outcome);
  };
  const share = (person: Person, threadId: string, userIds: string[]) =>
    rpc<{ saved: boolean }>(person, "koalaChats/sharing", { threadId }).then((view) =>
      rpc<{ saved: boolean }>(person, "koalaChats/setSharing", {
        threadId,
        version: (view as unknown as { chat: { version: number } }).chat.version,
        recipients: userIds.map((id) => ({ kind: "user", id })),
      }),
    );
  // Someone outside the space is refused the list itself.
  const readable = (person: Person, threadId: string) =>
    rpc<{ chats: Array<{ threadId: string }> }>(person, "koalaChats/list", {}).then(
      (list) => list.chats.some((chat) => chat.threadId === threadId),
      () => false,
    );

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-chat-agents-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-chat-agents-key",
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
    for (const name of ["Coordinamento", "Grafica", "Legale"]) {
      const bot = await rpc<{ id: string }>(owner, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      agents[name] = bot.id;
    }
    // Everyone may use Coordinamento and Grafica; Legale stays with the owner and administrators.
    for (const name of ["Coordinamento", "Grafica"])
      await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES (${`${agents[name]}-everyone`},${owner.actor.spaceId},${agents[name]},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("adds Legale to the owner's private chat on her request and Legale answers there", async () => {
    const chat = await open(owner, "Coordinamento");
    expect(
      await say(
        owner,
        "Coordinamento",
        chat,
        "add the agent named Legale to this chat and ask: prepara l'informativa privacy",
      ),
    ).toBe("succeeded");
    expect(await added(chat)).toEqual([agents.Legale]);
    expect(await notes(chat)).toContain(
      "Legale aggiunto alla chat su richiesta di Marta Inventata",
    );
    const answers = await db().message.findMany({
      where: { threadId: chat, role: "bot", botId: agents.Legale },
    });
    expect(answers.length).toBeGreaterThan(0);
    const handoff = await db().message.findFirst({
      where: { threadId: chat, botId: agents.Coordinamento, role: "bot" },
      orderBy: { seq: "asc" },
    });
    expect(handoff?.blocks).toEqual([
      expect.objectContaining({ kind: "handoff", toBotId: agents.Legale }),
    ]);
    // Nothing went to Legale's own conversations.
    const elsewhere = await db().message.count({
      where: { botId: agents.Coordinamento, thread: { botId: agents.Legale } },
    });
    expect(elsewhere).toBe(0);
    // Someone who cannot use Legale can no longer be offered this chat.
    const sharing = await rpc<{ candidates: Array<{ id: string; eligible: boolean }> }>(
      owner,
      "koalaChats/sharing",
      { threadId: chat },
    );
    expect(sharing.candidates.find((row) => row.id === member.actor.userId)?.eligible).toBe(false);
    expect(sharing.candidates.find((row) => row.id === admin.actor.userId)?.eligible).toBe(true);
    // The owner takes it out again; the line says so.
    expect(
      await say(owner, "Coordinamento", chat, "remove the agent named Legale from this chat"),
    ).toBe("succeeded");
    expect(await added(chat)).toEqual([]);
    expect(await notes(chat)).toContain("Legale tolto dalla chat su richiesta di Marta Inventata");
  });

  it("refuses an agent someone who sees the chat cannot use, and a person who did not open the chat", async () => {
    const chat = await open(owner, "Coordinamento");
    await share(owner, chat, [member.actor.userId, admin.actor.userId]);
    expect(
      await say(
        owner,
        "Coordinamento",
        chat,
        "add the agent named Legale to this chat and ask: prepara il contratto",
      ),
    ).toBe("error");
    expect(await added(chat)).toEqual([]);
    // Gino reads and writes the shared chat, but only Marta opened it.
    expect(
      await say(
        admin,
        "Coordinamento",
        chat,
        "add the agent named Grafica to this chat and ask: prepara il logo",
      ),
    ).toBe("error");
    expect(await added(chat)).toEqual([]);
    // Zoe is in another company: no agent of hers or of anyone else can join.
    const own = await open(owner, "Coordinamento");
    expect(
      await say(
        owner,
        "Coordinamento",
        own,
        "add the agent named Nessuno to this chat and ask: ciao",
      ),
    ).toBe("error");
    expect(await readable(outsider, own)).toBe(false);
  });

  it("lets an added agent read this chat only, never the person's other chats", async () => {
    const other = await open(owner, "Grafica");
    expect(await say(owner, "Grafica", other, "search my chats for Domande")).toBe("succeeded");
    const chat = await open(owner, "Coordinamento");
    expect(
      await say(
        owner,
        "Coordinamento",
        chat,
        "add the agent named Grafica to this chat and ask: search my chats for Domande",
      ),
    ).toBe("succeeded");
    expect(await outcomeOf(chat, "Grafica", "search_history")).toEqual(["error"]);
  });

  it("hides the chat from a person who can no longer use every agent in it", async () => {
    const chat = await open(owner, "Coordinamento");
    await share(owner, chat, [member.actor.userId]);
    expect(
      await say(
        owner,
        "Coordinamento",
        chat,
        "add the agent named Grafica to this chat and ask: prepara una bozza",
      ),
    ).toBe("succeeded");
    expect(await readable(member, chat)).toBe(true);
    await db()
      .$executeRaw`DELETE FROM koala_access_grants WHERE id=${`${agents.Grafica}-everyone`}`;
    expect(await readable(member, chat)).toBe(false);
    await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
      VALUES (${`${agents.Grafica}-everyone`},${owner.actor.spaceId},${agents.Grafica},'everyone','full')`;
    expect(await readable(member, chat)).toBe(true);
  });

  it("lets the owner add and remove an agent by hand in the Share sheet, with the same rules", async () => {
    const chat = await open(owner, "Coordinamento");
    await share(owner, chat, [member.actor.userId]);
    const call = (person: Person, route: string, botId: string) =>
      handles.app.request(`/rpc/koalaChats/${route}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: person.cookie,
          "x-rakazo-space-id": owner.actor.spaceId,
        },
        body: JSON.stringify({ json: { threadId: chat, botId } }),
      });
    // Ada reads the chat but cannot use Legale: refused, with her name, nothing changed.
    const refused = await call(owner, "addAgent", agents.Legale!);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ json: { data: { names: ["Ada Inventata"] } } });
    expect(await added(chat)).toEqual([]);
    const view = await rpc<{ agentChoices: Array<{ id: string }> }>(owner, "koalaChats/sharing", {
      threadId: chat,
    });
    expect(view.agentChoices.map((row) => row.id).sort()).toEqual(
      [agents.Grafica, agents.Legale].sort(),
    );
    // Only the person who opened the chat changes its agents.
    expect((await call(member, "addAgent", agents.Grafica!)).status).toBe(403);
    expect((await call(owner, "addAgent", agents.Grafica!)).status).toBe(200);
    expect(await added(chat)).toEqual([agents.Grafica]);
    expect(await notes(chat)).toContain(
      "Grafica aggiunto alla chat su richiesta di Marta Inventata",
    );
    const seen = await rpc<{ agents: Array<{ name: string }> }>(member, "koalaChats/sharing", {
      threadId: chat,
    });
    expect(seen.agents).toEqual([{ id: agents.Grafica, name: "Grafica" }]);
    expect((await call(owner, "removeAgent", agents.Grafica!)).status).toBe(200);
    expect(await added(chat)).toEqual([]);
    expect(await notes(chat)).toContain("Grafica tolto dalla chat su richiesta di Marta Inventata");
  });
});
