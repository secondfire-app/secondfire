import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { koalaConvertGroupToTeam } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner: a team is like an agent made of
 * agents with a leader, with its own chats; a whole team joins any chat. Real turns on the
 * restricted PostgreSQL role, with invented people and agents.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56685";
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
  type Team = { id: string; name: string; leaderBotId: string; members: Array<{ id: string }> };
  const call = (person: Person, route: string, input: unknown) =>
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
  const teamsOf = async (person: Person) =>
    (await rpc<{ teams: Team[]; canCreate: boolean }>(person, "koalaTeams/list")).teams;
  const createTeam = (person: Person, name: string, members: string[], leader: string) =>
    rpc<Team>(person, "koalaTeams/create", {
      name,
      botIds: members.map((agent) => agents[agent]!),
      leaderBotId: agents[leader]!,
    });
  /** Runs started by one message, by agent name, once they all ended. */
  async function send(
    person: Person,
    threadId: string,
    botId: string,
    text: string,
    replyTo?: string,
  ) {
    const receipt = await rpc<{ messageId?: string; runIds: string[] }>(person, "threads/send", {
      botId,
      threadId,
      text,
      clientNonce: randomUUID(),
      ...(replyTo ? { replyToMessageId: replyTo } : {}),
    });
    const message = await db().message.findFirstOrThrow({
      where: { threadId, role: "user" },
      orderBy: { seq: "desc" },
    });
    let runs: Array<{ botId: string; status: string }> = [];
    await vi.waitFor(
      async () => {
        runs = await db().run.findMany({ where: { sourceMessageId: message.id } });
        expect(runs.length).toBeGreaterThan(0);
        expect(runs.filter((run) => run.status !== "completed")).toEqual([]);
      },
      { timeout: 20_000, interval: 100 },
    );
    const names = Object.fromEntries(Object.entries(agents).map(([name, id]) => [id, name]));
    return { receipt, message, answered: runs.map((run) => names[run.botId]).sort() };
  }
  const notes = async (threadId: string) =>
    (await db().message.findMany({ where: { threadId, role: "system" }, orderBy: { seq: "asc" } }))
      .flatMap((message) => message.blocks as Array<{ kind: string; text?: string }>)
      .filter((block) => block.kind === "meta")
      .map((block) => block.text);
  const share = (person: Person, threadId: string, userIds: string[]) =>
    rpc<{ chat: { version: number } }>(person, "koalaChats/sharing", { threadId }).then((view) =>
      rpc(person, "koalaChats/setSharing", {
        threadId,
        version: view.chat.version,
        recipients: userIds.map((id) => ({ kind: "user", id })),
      }),
    );

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-agent-teams-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-agent-teams-key",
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
    for (const name of ["Coordinamento", "Designer", "Sviluppo", "Archivio"]) {
      const bot = await rpc<{ id: string }>(owner, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      agents[name] = bot.id;
    }
    // Everyone may use the three web agents; Archivio stays with the owner and administrators.
    for (const name of ["Coordinamento", "Designer", "Sviluppo"])
      await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES (${`${agents[name]}-everyone`},${owner.actor.spaceId},${agents[name]},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("creates a team from the app; members who can use its agents see it, only managers create", async () => {
    const team = await createTeam(
      owner,
      "Sito web",
      ["Coordinamento", "Designer", "Sviluppo"],
      "Coordinamento",
    );
    expect(team).toMatchObject({ name: "Sito web", leaderBotId: agents.Coordinamento });
    expect((await teamsOf(member)).map((row) => row.name)).toContain("Sito web");
    expect(await teamsOf(outsider).catch(() => [])).toEqual([]);
    const refused = await call(member, "koalaTeams/create", {
      name: "Di Ada",
      botIds: [agents.Designer],
      leaderBotId: agents.Designer,
    });
    expect(refused.status).toBe(403);
    // A team with Archivio exists, but Ada cannot use Archivio, so she does not see it.
    await createTeam(admin, "Riservato", ["Archivio", "Designer"], "Archivio");
    expect((await teamsOf(member)).map((row) => row.name)).not.toContain("Riservato");
    expect((await teamsOf(owner)).map((row) => row.name)).toContain("Riservato");
  });

  it("answers a team's chat with its leader; another agent only when named or replied to", async () => {
    const team = (await teamsOf(owner)).find((row) => row.name === "Sito web")!;
    const chat = await rpc<{ threadId: string; botId: string }>(
      owner,
      "koalaChats/createTeamChat",
      {
        teamId: team.id,
        clientNonce: randomUUID(),
      },
    );
    expect(chat.botId).toBe(agents.Coordinamento);
    const listed = await rpc<{ chats: Array<{ threadId: string; team: { name: string } | null }> }>(
      owner,
      "koalaChats/list",
      { teamId: team.id },
    );
    expect(listed.chats).toEqual([
      expect.objectContaining({
        threadId: chat.threadId,
        team: expect.objectContaining({ name: "Sito web" }),
      }),
    ]);
    // The leader's own list of chats leaves the team's chats out.
    const leaderChats = await rpc<{ chats: Array<{ threadId: string }> }>(
      owner,
      "koalaChats/list",
      {
        botId: agents.Coordinamento,
      },
    );
    expect(leaderChats.chats.map((row) => row.threadId)).not.toContain(chat.threadId);
    expect((await send(owner, chat.threadId, chat.botId, "ciao a tutti")).answered).toEqual([
      "Coordinamento",
    ]);
    expect(
      (await send(owner, chat.threadId, chat.botId, "@Designer prepara la home")).answered,
    ).toEqual(["Coordinamento", "Designer"]);
    const designerReply = await db().message.findFirstOrThrow({
      where: { threadId: chat.threadId, role: "bot", botId: agents.Designer },
      orderBy: { seq: "desc" },
    });
    expect(
      (await send(owner, chat.threadId, chat.botId, "va bene, procedi", designerReply.id)).answered,
    ).toEqual(["Coordinamento", "Designer"]);
    // A new leader answers the team's chats from now on.
    await rpc(owner, "koalaTeams/update", { teamId: team.id, leaderBotId: agents.Designer });
    expect((await send(owner, chat.threadId, agents.Designer!, "chi c'è?")).answered).toEqual([
      "Designer",
    ]);
    await rpc(owner, "koalaTeams/update", { teamId: team.id, leaderBotId: agents.Coordinamento });
  });

  it("keeps the barrier: nobody reads a team's chat without using all its agents", async () => {
    const team = (await teamsOf(owner)).find((row) => row.name === "Sito web")!;
    const chat = await rpc<{ threadId: string }>(owner, "koalaChats/createTeamChat", {
      teamId: team.id,
      clientNonce: randomUUID(),
    });
    await share(owner, chat.threadId, [member.actor.userId]);
    // Ada reads this chat and cannot use Archivio: Archivio cannot join the team.
    const refused = await call(owner, "koalaTeams/update", {
      teamId: team.id,
      botIds: [...team.members.map((row) => row.id), agents.Archivio],
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ json: { data: { names: ["Ada Inventata"] } } });
    expect((await teamsOf(owner)).find((row) => row.id === team.id)?.members).toHaveLength(3);
  });

  it("adds a whole team to an agent's chat, by hand and with add_chat_agent, with a visible line", async () => {
    const own = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Sviluppo,
      clientNonce: randomUUID(),
    });
    const team = (await teamsOf(owner)).find((row) => row.name === "Sito web")!;
    expect(
      (await call(owner, "koalaChats/addTeam", { threadId: own.threadId, teamId: team.id })).status,
    ).toBe(200);
    expect(await notes(own.threadId)).toContain(
      "Team Sito web aggiunto alla chat su richiesta di Marta Inventata",
    );
    // The chat's agent answers; the team only when named.
    expect((await send(owner, own.threadId, agents.Sviluppo!, "ciao")).answered).toEqual([
      "Sviluppo",
    ]);
    expect(
      (await send(owner, own.threadId, agents.Sviluppo!, "@Designer un colore?")).answered,
    ).toEqual(["Designer", "Sviluppo"]);
    // A team with an agent Ada cannot use cannot join a chat she reads.
    const shared = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Designer,
      clientNonce: randomUUID(),
    });
    await share(owner, shared.threadId, [member.actor.userId]);
    const reserved = (await teamsOf(owner)).find((row) => row.name === "Riservato")!;
    const refused = await call(owner, "koalaChats/addTeam", {
      threadId: shared.threadId,
      teamId: reserved.id,
    });
    expect(refused.status).toBe(400);
    // The agent does it on the person's request, and hands the leader the work.
    const asked = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Archivio,
      clientNonce: randomUUID(),
    });
    const sent = await send(
      owner,
      asked.threadId,
      agents.Archivio!,
      "add the team named Sito web to this chat and ask: prepara il menu",
    );
    // The team's leader gets the work on the person's own message, in this chat.
    expect(sent.answered).toEqual(["Archivio", "Coordinamento"]);
    expect(await notes(asked.threadId)).toContain(
      "Team Sito web aggiunto alla chat su richiesta di Marta Inventata",
    );
  });

  it("creates a team with the agent on the person's request, never on a member's", async () => {
    const chat = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Coordinamento,
      clientNonce: randomUUID(),
    });
    await send(
      owner,
      chat.threadId,
      agents.Coordinamento!,
      "create a team named Reparto grafico with Designer, Sviluppo and leader Designer",
    );
    expect((await teamsOf(owner)).find((row) => row.name === "Reparto grafico")).toMatchObject({
      leaderBotId: agents.Designer,
    });
    const mine = await rpc<{ threadId: string }>(member, "koalaChats/create", {
      botId: agents.Coordinamento,
      clientNonce: randomUUID(),
    });
    await send(
      member,
      mine.threadId,
      agents.Coordinamento!,
      "create a team named Di Ada with Designer and leader Designer",
    );
    expect((await teamsOf(owner)).map((row) => row.name)).not.toContain("Di Ada");
  });

  it("turns a group into a team, its chat into the team's first chat with its history", async () => {
    const group = await rpc<{ id: string; threadId: string }>(owner, "groups/create", {
      name: "Vecchio sito",
      botIds: [agents.Coordinamento, agents.Designer],
    });
    const thread = await db().thread.findFirstOrThrow({ where: { groupId: group.id } });
    const before = await db().message.count({ where: { threadId: thread.id } });
    const converted = await koalaConvertGroupToTeam(handles.prisma, {
      spaceId: owner.actor.spaceId,
      groupId: group.id,
      leaderBotId: agents.Coordinamento!,
    });
    expect(converted).toMatchObject({
      threadId: thread.id,
      viewers: expect.arrayContaining([member.actor.userId, admin.actor.userId]),
    });
    expect(await db().chatGroup.count({ where: { id: group.id } })).toBe(0);
    expect(await db().message.count({ where: { threadId: thread.id } })).toBe(before);
    const team = (await teamsOf(owner)).find((row) => row.name === "Vecchio sito")!;
    expect(team.leaderBotId).toBe(agents.Coordinamento);
    // Who saw the group sees the chat, now the team's.
    const seen = await rpc<{ chats: Array<{ threadId: string }> }>(member, "koalaChats/list", {
      teamId: team.id,
    });
    expect(seen.chats.map((row) => row.threadId)).toEqual([thread.id]);
  });
});
