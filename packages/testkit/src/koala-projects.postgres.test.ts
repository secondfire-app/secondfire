import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { purgeKoalaDeletedProjects } from "@rakazo/db";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, progetti (21/11/2026), approved by the owner: a practice becomes a project, with
 * its chats, agents and teams, files, memory folder and the chat actions. Real requests and turns
 * on the restricted PostgreSQL role, with invented people and agents.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56695";
type Person = { cookie: string; actor: Actor };
type Project = {
  id: string;
  title: string;
  clientName: string | null;
  stage: string;
  dueDate: string | null;
  doneAt: string | null;
  deletedAt: string | null;
  memoryFolder: string;
  pinned: boolean;
  canDelete: boolean;
  chats: Array<{ threadId: string; title: string }>;
  agents: Array<{ kind: string; id: string; name: string }>;
  members: Array<{ userId: string }>;
};

(available ? describe : describe.skip)("Koala projects", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let admin: Person;
  let member: Person;
  let outsider: Person;
  let directory: string;
  const agents: Record<string, string> = {};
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
  const projectsOf = async (
    person: Person,
    input: { archived?: boolean; deleted?: boolean } = {},
  ) => (await rpc<{ projects: Project[] }>(person, "practices/projects", input)).projects;
  const create = async (person: Person, input: Record<string, unknown>) =>
    (await rpc<{ practice: { id: string } }>(person, "practices/create", input)).practice.id;
  const projectOf = async (person: Person, practiceId: string) =>
    rpc<{ project: Project; files: unknown[]; memory: { folder: string } }>(
      person,
      "practices/project",
      { practiceId },
    );
  /** Sends a message and waits for the runs it started; returns the agent's last reply text. */
  async function send(person: Person, threadId: string, botId: string, text: string) {
    await rpc(person, "threads/send", { botId, threadId, text, clientNonce: randomUUID() });
    const message = await db().message.findFirstOrThrow({
      where: { threadId, role: "user" },
      orderBy: { seq: "desc" },
    });
    await vi.waitFor(
      async () => {
        const runs = await db().run.findMany({ where: { sourceMessageId: message.id } });
        expect(runs.length).toBeGreaterThan(0);
        expect(runs.filter((run) => run.status !== "completed")).toEqual([]);
      },
      { timeout: 20_000, interval: 100 },
    );
    const reply = await db().message.findFirstOrThrow({
      where: { threadId, role: "bot" },
      orderBy: { seq: "desc" },
    });
    return (reply.blocks as Array<{ kind?: string; type?: string; text?: string }>)
      .map((block) => block.text ?? "")
      .join("\n");
  }

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-projects-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-projects-key",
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
    for (const name of ["Coordinamento", "Designer", "Sviluppo"]) {
      const bot = await rpc<{ id: string }>(owner, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: false,
      });
      agents[name] = bot.id;
      await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
        VALUES (${`${bot.id}-everyone`},${owner.actor.spaceId},${bot.id},'everyone','full')`;
    }
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("shows a project only to its people, the owner and the administrators", async () => {
    const id = await create(member, { title: "Sito web" });
    const sito = (await projectsOf(member)).find((project) => project.id === id)!;
    expect(sito).toMatchObject({
      title: "Sito web",
      clientName: null,
      stage: "todo",
      dueDate: null,
      memoryFolder: "progetti/sito-web",
      canDelete: false,
    });
    expect((await projectsOf(owner)).map((project) => project.id)).toContain(id);
    expect((await projectsOf(admin)).map((project) => project.id)).toContain(id);
    expect((await projectsOf(admin)).find((project) => project.id === id)?.canDelete).toBe(true);
    // Another company person sees nothing until assigned.
    const other = await create(owner, { title: "Riservato", clientName: "Bianchi Srl" });
    expect((await projectsOf(member)).map((project) => project.id)).not.toContain(other);
    expect((await call(member, "practices/project", { practiceId: other })).status).toBe(404);
    await rpc(owner, "practices/addPerson", {
      practiceId: other,
      userId: member.actor.userId,
      role: "member",
    });
    expect((await projectsOf(member)).find((project) => project.id === other)).toMatchObject({
      clientName: "Bianchi Srl",
      stage: "todo",
    });
    // Someone outside the company sees none of them.
    expect((await call(outsider, "practices/projects", {})).status).toBeGreaterThanOrEqual(400);
    // The same memory folder name is never given twice.
    const twin = await create(owner, { title: "Sito web" });
    expect((await projectOf(owner, twin)).project.memoryFolder).toBe("progetti/sito-web-2");
  });

  it("changes stage, due date and name; pins for each person alone", async () => {
    const id = await create(owner, { title: "Newsletter", dueDate: "2026-12-01" });
    let project = (
      await rpc<{ project: Project }>(owner, "practices/update", {
        practiceId: id,
        stage: "done",
        title: "Newsletter di dicembre",
      })
    ).project;
    expect(project).toMatchObject({ stage: "done", title: "Newsletter di dicembre" });
    expect(project.doneAt).not.toBeNull();
    // The memory folder stays where the notes are.
    expect(project.memoryFolder).toBe("progetti/newsletter");
    project = (
      await rpc<{ project: Project }>(owner, "practices/update", {
        practiceId: id,
        stage: "in_progress",
        dueDate: null,
      })
    ).project;
    expect(project).toMatchObject({ stage: "in_progress", doneAt: null, dueDate: null });
    expect(
      (await call(owner, "practices/update", { practiceId: id, dueDate: "2026-02-31" })).status,
    ).toBe(400);
    await rpc(owner, "practices/setPinned", { practiceId: id, pinned: true });
    expect((await projectsOf(owner))[0]).toMatchObject({ id, pinned: true });
    expect((await projectsOf(admin)).find((row) => row.id === id)?.pinned).toBe(false);
  });

  it("makes chats inside a project, with an agent, a team or more agents; the agent knows the project", async () => {
    const id = await create(owner, { title: "Sito vetrina", dueDate: "2026-11-28" });
    await rpc(owner, "practices/addPerson", {
      practiceId: id,
      userId: member.actor.userId,
      role: "member",
    });
    const chat = await rpc<{ threadId: string; botId: string }>(owner, "practices/createChat", {
      practiceId: id,
      botIds: [agents.Coordinamento],
      clientNonce: randomUUID(),
    });
    let project = (await projectOf(owner, id)).project;
    expect(project.chats.map((row) => row.threadId)).toEqual([chat.threadId]);
    expect(project.agents).toEqual([
      expect.objectContaining({ kind: "agent", id: agents.Coordinamento, name: "Coordinamento" }),
    ]);
    // The chat stays the person's own: Ada is on the project but does not read Marta's chat.
    expect((await projectOf(member, id)).project.chats).toEqual([]);
    const answer = await send(owner, chat.threadId, chat.botId, "which project is this chat in?");
    expect(answer).toContain('This chat belongs to the project "Sito vetrina"');
    expect(answer).toContain("Project status: to do.");
    expect(answer).toContain("Due date: 2026-11-28.");
    expect(answer).toContain('Project memory folder: "progetti/sito-vetrina/"');
    // A chat outside projects gets no project.
    const outside = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Designer,
      clientNonce: randomUUID(),
    });
    expect(
      await send(owner, outside.threadId, agents.Designer!, "which project is this chat in?"),
    ).toContain("This chat is in no project.");

    // A team, and two agents together.
    const team = await rpc<{ id: string }>(owner, "koalaTeams/create", {
      name: "Squadra web",
      botIds: [agents.Coordinamento, agents.Designer, agents.Sviluppo],
      leaderBotId: agents.Coordinamento,
    });
    const teamChat = await rpc<{ threadId: string; botId: string }>(owner, "practices/createChat", {
      practiceId: id,
      teamId: team.id,
      clientNonce: randomUUID(),
    });
    expect(teamChat.botId).toBe(agents.Coordinamento);
    const pair = await rpc<{ threadId: string }>(owner, "practices/createChat", {
      practiceId: id,
      botIds: [agents.Designer, agents.Sviluppo],
      clientNonce: randomUUID(),
    });
    const sharing = await rpc<{ agents: Array<{ id: string }> }>(owner, "koalaChats/sharing", {
      threadId: pair.threadId,
    });
    expect(sharing.agents.map((agent) => agent.id)).toEqual([agents.Sviluppo]);
    project = (await projectOf(owner, id)).project;
    expect(project.chats.map((row) => row.threadId).sort()).toEqual(
      [chat.threadId, teamChat.threadId, pair.threadId].sort(),
    );
    expect(project.agents.map((agent) => agent.name).sort()).toEqual(
      ["Coordinamento", "Designer", "Squadra web", "Sviluppo"].sort(),
    );

    // «Sposta in un progetto»: one project at a time, and out of projects.
    const other = await create(owner, { title: "Preventivi" });
    await rpc(owner, "practices/moveChat", { threadId: pair.threadId, practiceId: other });
    expect((await projectOf(owner, id)).project.chats.map((row) => row.threadId)).not.toContain(
      pair.threadId,
    );
    expect((await projectOf(owner, other)).project.chats.map((row) => row.threadId)).toEqual([
      pair.threadId,
    ]);
    const bound = await call(owner, "practices/bindChat", {
      practiceId: id,
      threadId: pair.threadId,
    });
    expect(bound.status).toBeGreaterThanOrEqual(400);
    await rpc(owner, "practices/moveChat", { threadId: pair.threadId, practiceId: null });
    expect((await projectOf(owner, other)).project.chats).toEqual([]);
    // Ada cannot move a chat she does not read.
    expect(
      (await call(member, "practices/moveChat", { threadId: chat.threadId, practiceId: null }))
        .status,
    ).toBe(404);
  });

  it("deletes with the written name, keeps 30 days in «Eliminati di recente», restores and purges", async () => {
    const id = await create(owner, { title: "Contratto fornitori" });
    await rpc(owner, "practices/addPerson", {
      practiceId: id,
      userId: member.actor.userId,
      role: "member",
    });
    const chat = await rpc<{ threadId: string }>(owner, "practices/createChat", {
      practiceId: id,
      botIds: [agents.Designer],
      clientNonce: randomUUID(),
    });
    // A person on the project may not delete it; the owner must write its name.
    expect(
      (
        await call(member, "practices/remove", {
          practiceId: id,
          confirmName: "Contratto fornitori",
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(owner, "practices/remove", { practiceId: id, confirmName: "Contratto" })).status,
    ).toBe(400);
    await rpc(owner, "practices/remove", { practiceId: id, confirmName: "contratto  FORNITORI" });
    expect((await projectsOf(owner)).map((project) => project.id)).not.toContain(id);
    expect((await projectsOf(member)).map((project) => project.id)).not.toContain(id);
    expect((await projectsOf(owner, { deleted: true })).map((project) => project.id)).toContain(id);
    expect((await projectsOf(admin, { deleted: true })).map((project) => project.id)).toContain(id);
    expect(await projectsOf(member, { deleted: true })).toEqual([]);
    // Nothing changes in a deleted project; then it comes back as it was.
    expect((await call(owner, "practices/update", { practiceId: id, stage: "done" })).status).toBe(
      404,
    );
    await rpc(owner, "practices/restore", { practiceId: id });
    expect((await projectOf(member, id)).project.title).toBe("Contratto fornitori");
    expect((await projectOf(owner, id)).project.chats.map((row) => row.threadId)).toEqual([
      chat.threadId,
    ]);

    // After 30 days the worker removes it for good; the chat stays, outside projects.
    await rpc(owner, "practices/remove", { practiceId: id, confirmName: "Contratto fornitori" });
    const early = await purgeKoalaDeletedProjects(handles.prisma);
    expect(early.map((project) => project.id)).not.toContain(id);
    await db()
      .$executeRaw`UPDATE koala_practices SET "deletedAt" = now() - interval '31 days' WHERE id = ${id}`;
    const purged = await purgeKoalaDeletedProjects(handles.prisma);
    expect(purged.map((project) => project.id)).toContain(id);
    expect(await db().$queryRaw`SELECT id FROM koala_practices WHERE id = ${id}`).toEqual([]);
    expect(
      await db().$queryRaw`SELECT id FROM koala_practice_work WHERE "practiceId" = ${id}`,
    ).toEqual([]);
    expect(await db().thread.findUnique({ where: { id: chat.threadId } })).not.toBeNull();
  });

  it("lets an agent create and change a project, and move its chat, on the person's request", async () => {
    const chat = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agents.Coordinamento,
      clientNonce: randomUUID(),
    });
    const created = await send(
      owner,
      chat.threadId,
      agents.Coordinamento!,
      `create a project named Nuovo logo due 2026-12-15 with people ${"Ada Inventata"}`,
    );
    expect(created).toBeTruthy();
    const logo = (await projectsOf(owner)).find((project) => project.title === "Nuovo logo");
    expect(logo).toMatchObject({ dueDate: "2026-12-15", stage: "todo" });
    expect(logo?.members.map((row) => row.userId).sort()).toEqual(
      [owner.actor.userId, member.actor.userId].sort(),
    );
    await send(
      owner,
      chat.threadId,
      agents.Coordinamento!,
      "set the project named Nuovo logo to done",
    );
    expect((await projectOf(owner, logo!.id)).project.stage).toBe("done");
    await send(
      owner,
      chat.threadId,
      agents.Coordinamento!,
      "move this chat to the project named Nuovo logo",
    );
    expect((await projectOf(owner, logo!.id)).project.chats.map((row) => row.threadId)).toEqual([
      chat.threadId,
    ]);
  });

  // Koala fork, koala dell'azienda (21/11/2026): the company koala's color.
  it("lets only the owner and the administrators choose the company koala's color", async () => {
    type Look = {
      looks: Array<{ spaceId: string; color: string }>;
      color: string;
      canEdit: boolean;
    };
    const before = await rpc<Look>(member, "koalaSpaceLook/list");
    expect(before).toMatchObject({ color: "#1CC3B0", canEdit: false });
    expect((await call(member, "koalaSpaceLook/set", { color: "#2A92FE" })).status).toBe(403);
    expect((await rpc<Look>(admin, "koalaSpaceLook/list")).canEdit).toBe(true);
    expect((await call(admin, "koalaSpaceLook/set", { color: "#123456" })).status).toBe(400);
    expect(await rpc(admin, "koalaSpaceLook/set", { color: "#2a92fe" })).toEqual({
      color: "#2A92FE",
    });
    const after = await rpc<Look>(member, "koalaSpaceLook/list");
    expect(after.color).toBe("#2A92FE");
    expect(after.looks).toContainEqual({ spaceId: owner.actor.spaceId, color: "#2A92FE" });
    // Someone outside the space reads nothing of it.
    const outside = await handles.app.request("/rpc/koalaSpaceLook/list", {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie: outsider.cookie },
      body: JSON.stringify({ json: {} }),
    });
    const theirs = ((await outside.json()) as { json: Look }).json;
    expect(theirs.looks.map((look) => look.spaceId)).not.toContain(owner.actor.spaceId);
    // The database refuses a member who writes directly, whatever the service says.
    const { runAsTenant } = await import("@rakazo/db");
    const scope = { spaceId: owner.actor.spaceId, userId: member.actor.userId };
    expect(
      await runAsTenant(
        scope,
        () =>
          handles.prisma.$executeRaw`UPDATE koala_space_looks SET color = '#FF3E51',
          "updatedByUserId" = ${member.actor.userId} WHERE "spaceId" = ${owner.actor.spaceId}`,
      ),
    ).toBe(0);
  });

  it("exports a project with its chats in a zip", async () => {
    const id = await create(owner, { title: "Archivio da esportare", clientName: "Verdi e figli" });
    const chat = await rpc<{ threadId: string; botId: string }>(owner, "practices/createChat", {
      practiceId: id,
      botIds: [agents.Sviluppo],
      clientNonce: randomUUID(),
    });
    await send(owner, chat.threadId, chat.botId, "ciao, prepariamo il preventivo");
    const response = await handles.app.request(`/api/koala/projects/${id}/export`, {
      headers: { origin, cookie: owner.cookie, "x-rakazo-space-id": owner.actor.spaceId },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(strFromU8(files["progetto.md"]!)).toContain("# Archivio da esportare");
    expect(strFromU8(files["progetto.md"]!)).toContain("Cliente: Verdi e figli");
    const chats = Object.keys(files).filter((name) => name.startsWith("chat/"));
    expect(chats).toHaveLength(1);
    expect(strFromU8(files[chats[0]!]!)).toContain("ciao, prepariamo il preventivo");
    // Someone who does not see the project gets nothing.
    const refused = await handles.app.request(`/api/koala/projects/${id}/export`, {
      headers: { origin, cookie: member.cookie, "x-rakazo-space-id": owner.actor.spaceId },
    });
    expect(refused.status).toBe(404);
  });
});
