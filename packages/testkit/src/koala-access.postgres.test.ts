import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createApp } from "@rakazo/api/app";
import { asSystem, createRepos, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const people = ["T", "A", "R", "B", "C", "D", "E", "X"] as const;
type Person = (typeof people)[number];
const respond = {
  mode: "respond",
  email: false,
  files: false,
  computer: false,
  instructions: false,
  memory: false,
  activity: true,
};

suite("Koala company access through HTTP and restricted PostgreSQL", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let db: typeof handles.prisma;
  let spaceId: string, botId: string, sales: string, warehouse: string;
  const tag = randomUUID();
  const dir = mkdtempSync(join(tmpdir(), "koala-access-test-"));
  const origin = "http://127.0.0.1:55462";
  const accounts = {} as Record<Person, { userId: string; spaceId: string; cookie: string }>;
  const raw = (person: Person, route: string, input: unknown = {}, space = spaceId) =>
    handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        origin,
        cookie: accounts[person].cookie,
        "content-type": "application/json",
        "x-rakazo-space-id": space,
      },
      body: JSON.stringify({ json: input }),
    });
  const rpc = async <T = Record<string, unknown>>(
    person: Person,
    route: string,
    input: unknown = {},
    space = spaceId,
  ): Promise<T> => {
    const response = await raw(person, route, input, space);
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    return body.json;
  };
  const grant = (
    id: string,
    recipient: string,
    target: string | null,
    level: string,
    boundaries: unknown = null,
    agent = botId,
  ) => db.$executeRaw`
    INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"teamId","userId",level,"ownBoundaries")
    VALUES (${id},${spaceId},${agent},${recipient},${recipient === "team" ? target : null},${recipient === "user" ? target : null},${level},${boundaries ? JSON.stringify(boundaries) : null}::jsonb)`;
  const makeBot = async (name: string) => {
    const bot = await db.bot.create({
      data: { spaceId, userId: accounts.T.userId, name, color: "blue" },
    });
    await db.thread.create({ data: { spaceId, userId: accounts.T.userId, botId: bot.id } });
    return bot.id;
  };
  beforeAll(async () => {
    process.env.BETTER_AUTH_URL = origin;
    process.env.WEB_ORIGIN = origin;
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      encryptionKey: "invented-access-encryption",
      dataDir: dir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
    });
    db = asSystem(handles.prisma);
    for (const person of people) {
      const response = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          name: person,
          email: `${person}-${tag}@example.test`,
          password: "invented-password12",
        }),
      });
      expect(response.status).toBe(200);
      accounts[person] = { cookie: sessionCookieHeader(response), userId: "", spaceId: "" };
      const me = await rpc<{ userId: string; spaceId: string }>(person, "me", {}, "");
      Object.assign(accounts[person], me);
    }
    spaceId = accounts.T.spaceId;
    const space = await db.space.findUniqueOrThrow({ where: { id: spaceId } });
    for (const person of ["A", "R", "B", "C", "D", "E"] as const) {
      const member = await db.member.create({
        data: {
          id: `${tag}-${person}`,
          organizationId: space.organizationId,
          userId: accounts[person].userId,
          role: "member",
          createdAt: new Date(),
        },
      });
      await db.spaceMember.upsert({
        where: { spaceId_userId: { spaceId, userId: accounts[person].userId } },
        create: {
          spaceId,
          userId: accounts[person].userId,
          organizationId: space.organizationId,
          id: `${member.id}-space`,
          role: "member",
          createdAt: new Date(),
        },
        update: { role: "member" },
      });
    }
    await db.$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId") VALUES (${spaceId},${accounts.A.userId})`;
    sales = `${tag}-sales`;
    warehouse = `${tag}-warehouse`;
    for (const [id, name] of [
      [sales, "Sales"],
      [warehouse, "Warehouse"],
    ])
      await db.$executeRaw`INSERT INTO koala_access_teams (id,"spaceId",name) VALUES (${id},${spaceId},${name})`;
    for (const [team, person] of [
      [sales, "R"],
      [sales, "B"],
      [sales, "D"],
      [warehouse, "C"],
      [warehouse, "D"],
    ] as const)
      await db.$executeRaw`INSERT INTO koala_access_team_members ("spaceId","teamId","userId","isLeader") VALUES (${spaceId},${team},${accounts[person].userId},${person === "R"})`;
    botId = await makeBot("Legal");
    await grant(`${tag}-sales-grant`, "team", sales, "limited", respond);
    await grant(`${tag}-warehouse-grant`, "team", warehouse, "hidden");
    await grant(`${tag}-B-grant`, "user", accounts.B.userId, "full");
    await grant(`${tag}-C-grant`, "user", accounts.C.userId, "limited", {
      ...respond,
      mode: "act",
      files: true,
      activity: false,
    });
  });
  afterAll(async () => {
    await handles?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["T", "owner"],
    ["A", "companyAdmin"],
    ["R", "teamLeader"],
    ["B", "member"],
  ] as const)(
    "exposes %s capabilities as %s without installation-admin names",
    async (person, role) => {
      const me = await rpc(person, "koalaAccess/me");
      expect(me).toMatchObject({
        role,
        shared: true,
        canManageAgents: person === "T" || person === "A",
      });
      expect(me).not.toHaveProperty("isAdmin");
      if (person === "R") expect(me.ledTeamIds).toEqual([sales]);
    },
  );
  it("keeps a one-person company undisrupted", async () => {
    expect(await rpc("X", "koalaAccess/me", {}, accounts.X.spaceId)).toMatchObject({
      role: "owner",
      shared: false,
    });
  });
  it.each(["R", "B", "C"] as const)("refuses every agent-management RPC for %s", async (person) => {
    const target = await makeBot("Role check");
    await grant(`${tag}-role-${person}`, "user", accounts[person].userId, "full", null, target);
    const files = [{ path: "AGENT.md", content: "Invented instructions" }];
    const paths: Array<[string, unknown]> = [
      ["create", { name: "Forbidden" }],
      ["duplicate", { botId: target }],
      ["update", { botId: target, name: "Forbidden" }],
      ["importPreview", { files }],
      [
        "importCreate",
        { name: "Forbidden", files, selection: { instructions: [], memory: [], skills: [] } },
      ],
      ["createFromTemplate", { templateId: "invented", version: 1 }],
      ["restoreInstructions", { botId: target, versionId: "invented", expectedInstructions: "" }],
      ["setComputer", { botId: target, mode: "team" }],
      ["archive", { botId: target }],
      ["restore", { botId: target }],
      ["remove", { botId: target }],
    ];
    for (const [path, input] of paths)
      expect((await raw(person, `bots/${path}`, input)).status, path).toBe(403);
    await expect(
      runAsSystem("verify company role in system creation path", () =>
        createRepos(handles.prisma).createBot(
          {
            spaceId,
            userId: accounts[person].userId,
            email: "invented@example.test",
            isDeploymentOwner: false,
          },
          { name: "Forbidden", description: "", instructions: "", notifyOnFinish: false },
        ),
      ),
    ).rejects.toMatchObject({ kind: "FORBIDDEN" });
    const imported = await handles.app.request("/api/account/import", {
      method: "POST",
      headers: {
        origin,
        cookie: accounts[person].cookie,
        "content-type": "application/zip",
        "x-rakazo-space-id": spaceId,
      },
      body: new Uint8Array([0]),
    });
    expect(imported.status).toBe(403);
    await db.bot.delete({ where: { id: target } });
  });
  it.each(["R", "B", "C"] as const)(
    "also refuses direct restricted-role updates and deletes for %s",
    async (person) => {
      await runAsTenant({ spaceId, userId: accounts[person].userId }, async () => {
        await expect(
          handles.prisma.bot.updateMany({
            where: { id: botId },
            data: { name: "Forbidden" },
          }),
        ).rejects.toThrow("Only the owner and company administrators");
        expect(await handles.prisma.bot.deleteMany({ where: { id: botId } })).toMatchObject({
          count: 0,
        });
      });
      expect(await db.bot.findUnique({ where: { id: botId } })).toMatchObject({ name: "Legal" });
    },
  );
  it("allows company administrators to create an agent that starts hidden", async () => {
    await runAsTenant({ spaceId, userId: accounts.A.userId }, () =>
      createRepos(handles.prisma).createBot(
        {
          spaceId,
          userId: accounts.A.userId,
          email: "invented@example.test",
          isDeploymentOwner: false,
        },
        { name: "Repository-created", description: "", instructions: "", notifyOnFinish: false },
      ),
    );
    const created = await rpc<{ id: string }>("A", "bots/create", { name: "New agent" });
    expect((await raw("E", "bots/get", { botId: created.id })).status).toBe(404);
    const access = await rpc<{ access: { level: string }; grants: unknown[] }>(
      "A",
      "koalaAccess/agent",
      { botId: created.id },
    );
    expect(access.access.level).toBe("full");
    expect(access.grants).toEqual([]);
  });
  it("keeps chat send, reading, and clearing available without agent-management rights", async () => {
    const chatBot = await makeBot("Chat permissions");
    await grant(`${tag}-chat`, "user", accounts.R.userId, "limited", respond, chatBot);
    const sent = await rpc("R", "threads/send", { botId: chatBot, text: "Invented message" });
    expect(sent).toHaveProperty("runId");
    await rpc("R", "threads/messages", { botId: chatBot });
    await rpc("R", "threads/clear", { botId: chatBot });
  });
  it("lets a leader change only members of the team they lead and previews actual lost agents", async () => {
    expect(
      (
        await raw("R", "koalaAccess/teamMember", {
          teamId: warehouse,
          userId: accounts.E.userId,
          present: true,
        })
      ).status,
    ).toBe(403);
    await rpc("R", "koalaAccess/teamMember", {
      teamId: sales,
      userId: accounts.E.userId,
      present: true,
    });
    expect(
      await rpc("R", "koalaAccess/removalPreview", { teamId: sales, userId: accounts.E.userId }),
    ).toMatchObject({ agents: [{ id: botId, name: "Legal" }] });
    await rpc("R", "koalaAccess/teamMember", {
      teamId: sales,
      userId: accounts.E.userId,
      present: false,
    });
    expect((await raw("E", "bots/get", { botId })).status).toBe(404);
    expect(
      (await raw("R", "koalaAccess/teamLeader", { teamId: sales, userId: accounts.B.userId }))
        .status,
    ).toBe(403);
  });
  it("reserves administrator appointments to the owner", async () => {
    expect(
      (
        await raw("A", "koalaAccess/personRole", {
          userId: accounts.B.userId,
          role: "companyAdmin",
          teamIds: [],
        })
      ).status,
    ).toBe(403);
    await rpc("T", "koalaAccess/personRole", {
      userId: accounts.E.userId,
      role: "companyAdmin",
      teamIds: [],
    });
    expect(await rpc("E", "koalaAccess/me")).toMatchObject({ role: "companyAdmin" });
    await rpc("T", "koalaAccess/personRole", {
      userId: accounts.E.userId,
      role: "member",
      teamIds: [],
    });
    expect(await rpc("E", "koalaAccess/me")).toMatchObject({ role: "member" });
  });
  it("allows administrators to create, rename, and delete teams", async () => {
    const team = await rpc<{ id: string }>("A", "koalaAccess/teamSave", { name: "Workshop" });
    await rpc("A", "koalaAccess/teamSave", { teamId: team.id, name: "New workshop" });
    await rpc("A", "koalaAccess/teamRemove", { teamId: team.id });
    expect((await raw("R", "koalaAccess/teamSave", { name: "Forbidden" })).status).toBe(403);
  });
  it("keeps dated private-chat policy history and notifies every member", async () => {
    expect((await raw("A", "koalaAccess/privacySet", { policy: "owner" })).status).toBe(403);
    await rpc("T", "koalaAccess/privacySet", { policy: "owner_and_admins" });
    await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
    const company = await rpc<{
      privacy: { policy: string; history: Array<{ changedByUserId: string; createdAt: string }> };
    }>("E", "koalaAccess/company");
    expect(company.privacy.policy).toBe("nobody");
    expect(company.privacy.history).toHaveLength(2);
    expect(
      company.privacy.history.every(
        (entry) =>
          entry.changedByUserId === accounts.T.userId && Boolean(Date.parse(entry.createdAt)),
      ),
    ).toBe(true);
    for (const person of people.filter((person) => person !== "X"))
      expect(await rpc<unknown[]>(person, "koalaAccess/notices")).toHaveLength(2);
  });
  it("reuses saved boundaries, requires an explicit global change, and can save a separate copy", async () => {
    const otherBot = await makeBot("Other agent");
    const preset = await rpc<{ id: string }>("A", "koalaAccess/boundarySave", {
      name: "Answers",
      boundaries: respond,
    });
    for (const agent of [botId, otherBot])
      await rpc("A", "koalaAccess/grantSet", {
        botId: agent,
        recipient: "user",
        userId: accounts.E.userId,
        level: "limited",
        boundaryId: preset.id,
      });
    expect(
      (
        await raw("A", "koalaAccess/boundarySave", {
          id: preset.id,
          name: "Answers",
          boundaries: { ...respond, memory: true },
        })
      ).status,
    ).toBe(409);
    await rpc("A", "koalaAccess/boundarySave", {
      id: preset.id,
      name: "Answers",
      boundaries: { ...respond, memory: true },
      change: "everywhere",
    });
    for (const agent of [botId, otherBot])
      expect(await rpc("E", "koalaAccess/agent", { botId: agent })).toMatchObject({
        access: { boundaries: { memory: true } },
      });
    const copy = await rpc<{ id: string }>("A", "koalaAccess/boundarySave", {
      id: preset.id,
      name: "Separate",
      boundaries: respond,
      change: "copy",
    });
    expect(copy.id).not.toBe(preset.id);
    expect((await raw("A", "koalaAccess/boundaryRemove", { id: preset.id })).status).toBe(409);
    await rpc("A", "koalaAccess/boundaryRemove", { id: copy.id });
    expect(
      (
        await raw("A", "koalaAccess/boundarySave", {
          name: "Invalid",
          boundaries: { ...respond, mode: "act", computer: true },
        })
      ).status,
    ).toBe(400);
  });
});
