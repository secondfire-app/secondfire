import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createApp } from "@rakazo/api/app";
import { asSystem, createRepos, readAccountExport, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const people = ["T", "A", "R", "B", "C", "D", "E", "X", "K"] as const;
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
    await db.$executeRaw`INSERT INTO koala_consultant_accounts ("userId") VALUES (${accounts.K.userId})`;
    await db.$executeRaw`INSERT INTO koala_consultant_assignments (id,"spaceId","consultantId","invitedByUserId")
      VALUES (${`${tag}-consultant`},${spaceId},${accounts.K.userId},${accounts.T.userId})`;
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
    botId = (await rpc<{ id: string }>("T", "bots/create", { name: "Legal" })).id;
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
  it.each(["R", "C", "E"] as const)(
    "enforces computer boundaries before any provider access for %s",
    async (person) => {
      for (const [route, input] of [
        ["takeover", {}],
        ["input", { kind: "key", payload: {} }],
        ["files", { path: "/" }],
        ["readFile", { path: "/invented.txt" }],
        ["downloadFile", { path: "/invented.txt" }],
        ["uploadFile", { path: "/invented.txt", contentBase64: "" }],
        ["terminalUrl", {}],
        ["commands", {}],
        ["reset", {}],
        ["recover", {}],
        ["update", {}],
        ["boot", {}],
        ["stop", {}],
        ["homeVersions", {}],
        ["restoreHomeVersion", { versionId: "invented-version" }],
      ] as Array<[string, Record<string, unknown>]>)
        expect((await raw(person, `computer/${route}`, { botId, ...input })).status, route).toBe(
          person === "E" ? 404 : 403,
        );
      for (const route of ["screenUrl", "preview"])
        expect((await raw(person, `computer/${route}`, { botId })).status, route).toBe(
          person === "R" ? 200 : person === "E" ? 404 : 403,
        );
    },
  );
  it("keeps an old control lease read-only after computer access is removed", async () => {
    const { koalaComputerScreenControl } = await import(
      "../../../apps/api/src/koala-access-computer.js"
    );
    for (const person of ["R", "B"] as const) {
      const actor = {
        spaceId,
        userId: accounts[person].userId,
        email: "invented@example.test",
        isDeploymentOwner: false,
      };
      expect(
        await runAsTenant(actor, () =>
          koalaComputerScreenControl(handles.prisma, actor, botId, true),
        ),
      ).toBe(person === "B");
    }
    const actor = {
      spaceId,
      userId: accounts.C.userId,
      email: "invented@example.test",
      isDeploymentOwner: false,
    };
    await expect(
      runAsTenant(actor, () => koalaComputerScreenControl(handles.prisma, actor, botId, true)),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it.each(people.filter((person) => person !== "K"))(
    "applies the access matrix to agent, chat, facets and aggregates for %s",
    async (person) => {
      const space = person === "X" ? accounts.X.spaceId : spaceId;
      const visible = person !== "E" && person !== "X";
      const full = person === "T" || person === "A" || person === "B";
      const activity = visible && person !== "C";
      for (const route of ["bots/list", "spaces/list"]) {
        const result = JSON.stringify(await rpc(person, route, {}, space));
        expect(result.includes(botId), `${person}:${route}`).toBe(visible);
      }
      for (const [route, input, allowed] of [
        ["bots/get", {}, visible],
        ["koalaAccess/agent", {}, visible],
        ["threads/head", {}, visible],
        ["threads/get", {}, visible],
        ["threads/messages", {}, visible],
        ["memory/list", {}, full],
        ["memory/budget", {}, full],
        ["scratchpad/list", {}, full],
        ["routines/list", {}, activity],
        ["koalaChecks/list", {}, activity],
        ["export/bot", {}, full],
      ] as Array<[string, Record<string, unknown>, boolean]>) {
        const response = await raw(person, route, { ...input, botId }, space);
        expect(response.status, `${person}:${route}`).toBe(allowed ? 200 : visible ? 403 : 404);
        if (!visible) {
          const absent = await raw(person, route, { ...input, botId: `${tag}-absent` }, space);
          expect(await response.json(), `${person}:${route}`).toEqual(await absent.json());
        }
      }
      if (!visible) {
        for (const [route, input] of [
          ["threads/send", { text: "Denied invented message" }],
          ["threads/subscribe", { cursor: -1 }],
        ] as Array<[string, Record<string, unknown>]>) {
          const response = await raw(person, route, { ...input, botId }, space);
          const absent = await raw(person, route, { ...input, botId: `${tag}-absent` }, space);
          expect(response.status, `${person}:${route}`).toBe(absent.status);
          expect(await response.text(), `${person}:${route}`).toBe(await absent.text());
        }
        for (const [route, input] of [
          ["search/query", { q: "Legal" }],
          ["runs/list", { filter: "recent" }],
          ["awaySummary/get", {}],
          ["personCalls/unread", {}],
          ["routines/listForMentions", { botIds: [botId] }],
        ])
          expect(
            JSON.stringify(await rpc(person, route as string, input, space)),
            `${person}:${route}`,
          ).not.toContain(botId);
      }
    },
  );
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
  it("returns clean forbidden for shared ordering, agent sections and archived-agent group restoration", async () => {
    const agents = [await makeBot("Shared ordering one"), await makeBot("Shared ordering two")];
    for (const id of agents) await grant(`${id}-everyone`, "everyone", null, "full", null, id);
    let groupId: string | undefined;
    try {
      const group = await rpc<{ id: string }>("T", "groups/create", {
        name: "Invented restore group",
        botIds: agents,
      });
      groupId = group.id;
      const section = await rpc<{ id: string }>("T", "botSections/create", {
        name: "Invented shared section",
        botId: agents[0],
      });
      const visible = await rpc<Array<{ id: string }>>("B", "bots/list", {});
      expect
        .soft(
          (await raw("B", "bots/reorder", { botIds: visible.map((bot) => bot.id).reverse() }))
            .status,
        )
        .toBe(403);
      expect
        .soft(
          (await raw("B", "botSections/create", { name: "Forbidden section", botId: agents[1] }))
            .status,
        )
        .toBe(403);
      expect
        .soft((await raw("B", "botSections/remove", { sectionId: section.id })).status)
        .toBe(403);
      await db.bot.update({ where: { id: agents[0] }, data: { archivedAt: new Date() } });
      await db.chatGroup.update({ where: { id: group.id }, data: { archivedAt: new Date() } });
      expect.soft((await raw("B", "groups/restore", { groupId: group.id })).status).toBe(403);
      expect((await raw("T", "groups/restore", { groupId: group.id })).status).toBe(200);
      await db.chatGroup.update({ where: { id: group.id }, data: { archivedAt: new Date() } });
      expect((await raw("B", "groups/restore", { groupId: group.id })).status).toBe(200);
      expect(
        (await raw("B", "botSections/create", { name: "Group only section", groupId: group.id }))
          .status,
      ).toBe(200);
      await rpc("T", "botSections/remove", { sectionId: section.id });
    } finally {
      if (groupId) await db.chatGroup.deleteMany({ where: { id: groupId } });
      await db.bot.deleteMany({ where: { id: { in: agents } } });
    }
  });
  it.each(["A", "B"] as const)(
    "links an owned agent across spaces using its company role (%s)",
    async (person) => {
      const targetSpace = person === "A" ? spaceId : accounts.B.spaceId;
      const activeSpace = person === "A" ? accounts.A.spaceId : spaceId;
      const agent = await rpc<{ id: string }>(
        person,
        "bots/create",
        { name: "Invented link target" },
        targetSpace,
      );
      try {
        const response = await raw(
          person,
          "messaging/link/start",
          { botId: agent.id },
          activeSpace,
        );
        expect(response.status, await response.clone().text()).toBe(200);
        expect((await response.json()).json.shared).toBe(person === "A" ? true : undefined);
        expect(
          await db.messagingLinkCode.findFirst({ where: { userId: accounts[person].userId } }),
        ).toMatchObject({ botId: agent.id, spaceId: targetSpace });
      } finally {
        await db.bot.delete({ where: { id: agent.id } });
      }
    },
  );
  it("does not inherit company management from the currently open space when linking", async () => {
    const agent = await makeBot("Invented member link target");
    await db.bot.update({ where: { id: agent }, data: { userId: accounts.B.userId } });
    await grant(`${agent}-full`, "user", accounts.B.userId, "full", null, agent);
    try {
      expect(
        (await raw("B", "messaging/link/start", { botId: agent }, accounts.B.spaceId)).status,
      ).toBe(403);
      expect(await db.messagingLinkCode.findFirst({ where: { botId: agent } })).toBeNull();
    } finally {
      await db.bot.delete({ where: { id: agent } });
    }
  });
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
  it("previews exactly the agents a person stops seeing, from effective access before and after", async () => {
    const team = `${tag}-preview-team`;
    await db.$executeRaw`INSERT INTO koala_access_teams (id,"spaceId",name) VALUES (${team},${spaceId},'Preview')`;
    for (const person of ["B", "E"] as const)
      await db.$executeRaw`INSERT INTO koala_access_team_members ("spaceId","teamId","userId") VALUES (${spaceId},${team},${accounts[person].userId})`;
    const onlyTeam = await makeBot("Only through the team");
    const alsoPersonal = await makeBot("Also personal for B");
    const alsoSales = await makeBot("Also through Sales");
    const alsoCompany = await makeBot("Also through the company");
    for (const [name, agent] of Object.entries({ onlyTeam, alsoPersonal, alsoSales, alsoCompany }))
      await grant(`${tag}-preview-${name}`, "team", team, "full", null, agent);
    await grant(`${tag}-preview-personal`, "user", accounts.B.userId, "full", null, alsoPersonal);
    await grant(`${tag}-preview-sales`, "team", sales, "full", null, alsoSales);
    await grant(`${tag}-preview-company`, "everyone", null, "full", null, alsoCompany);
    const lost = async (person: "B" | "E") =>
      (
        await rpc<{ agents: Array<{ id: string }> }>("A", "koalaAccess/removalPreview", {
          teamId: team,
          userId: accounts[person].userId,
        })
      ).agents
        .map((agent) => agent.id)
        .sort();
    // B is in Sales and has a personal access; E has only this team and the company access.
    const expected = {
      B: [onlyTeam].sort(),
      E: [onlyTeam, alsoPersonal, alsoSales].sort(),
    };
    for (const person of ["B", "E"] as const) {
      expect(await lost(person)).toEqual(expected[person]);
      // The preview changes nothing: every agent is still there before the real removal.
      for (const agent of [onlyTeam, alsoPersonal, alsoSales, alsoCompany])
        expect((await raw(person, "bots/get", { botId: agent })).status, person).toBe(200);
      await rpc("A", "koalaAccess/teamMember", {
        teamId: team,
        userId: accounts[person].userId,
        present: false,
      });
      for (const agent of [onlyTeam, alsoPersonal, alsoSales, alsoCompany])
        expect((await raw(person, "bots/get", { botId: agent })).status, `${person} ${agent}`).toBe(
          expected[person].includes(agent) ? 404 : 200,
        );
    }
  });
  it("lists team grants and company fallback with provenance, without personal overrides or hidden-agent leaks", async () => {
    const inherited = await makeBot("Inherited team agent");
    const excluded = await makeBot("Excluded team agent");
    const personal = await makeBot("Personal agent only");
    const leaderHidden = await makeBot("Hidden from leader");
    await grant(`${tag}-inherited`, "everyone", null, "full", null, inherited);
    await grant(`${tag}-excluded-company`, "everyone", null, "full", null, excluded);
    await grant(`${tag}-excluded-team`, "team", sales, "hidden", null, excluded);
    await grant(`${tag}-personal-only`, "user", accounts.R.userId, "full", null, personal);
    await grant(`${tag}-leader-hidden-team`, "team", sales, "limited", respond, leaderHidden);
    await grant(
      `${tag}-leader-hidden-user`,
      "user",
      accounts.R.userId,
      "hidden",
      null,
      leaderHidden,
    );
    type TeamAgents = {
      agents: Array<{ id: string; name: string; source: string; level: string }>;
    };
    for (const person of ["T", "A", "R", "B"] as const) {
      const { agents } = await rpc<TeamAgents>(person, "koalaAccess/team", { teamId: sales });
      expect(agents).toContainEqual({ id: botId, name: "Legal", source: "team", level: "limited" });
      expect(agents).toContainEqual({
        id: inherited,
        name: "Inherited team agent",
        source: "everyone",
        level: "full",
      });
      expect(agents.some((agent) => agent.id === excluded || agent.id === personal)).toBe(false);
      expect(agents.some((agent) => agent.id === leaderHidden)).toBe(person !== "R");
    }
    for (const route of ["bots/get", "koalaAccess/agent"]) {
      const hidden = await raw("R", route, { botId: leaderHidden });
      const missing = await raw("R", route, { botId: `${tag}-nonexistent` });
      expect(hidden.status).toBe(404);
      expect(hidden.status).toBe(missing.status);
      expect(await hidden.json()).toEqual(await missing.json());
    }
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
    for (const person of people.filter((person) => person !== "X" && person !== "K"))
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
  it("redacts instructions and their history in every agent response for R and C", async () => {
    const secret = `invented-instructions-${tag}`;
    await db.bot.update({
      where: { id: botId },
      data: {
        instructions: secret,
        instructionHistory: [
          {
            id: "old",
            instructions: `${secret}-old`,
            reason: "Invented",
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });
    for (const person of ["R", "C"] as const) {
      const detail = await rpc(person, "bots/get", { botId });
      expect(detail).toMatchObject({ instructions: "", instructionHistory: [] });
      for (const route of ["bots/list", "spaces/list"]) {
        expect(JSON.stringify(await rpc(person, route))).not.toContain(secret);
      }
      expect((await raw(person, "export/bot", { botId })).status).toBe(403);
    }
    for (const person of ["T", "A", "B"] as const)
      expect(await rpc(person, "bots/get", { botId })).toMatchObject({ instructions: secret });
  });

  it("closes memory and scratchpad routes including identifier-based writes and aggregate exports", async () => {
    const content = `invented-memory-${tag}`;
    const document = await db.memoryDocument.create({
      data: {
        spaceId,
        userId: accounts.T.userId,
        botId,
        scope: "bot",
        path: "invented.md",
        content,
      },
    });
    const item = await db.scratchpadItem.create({
      data: {
        spaceId,
        userId: accounts.T.userId,
        botId,
        title: content,
        notes: content,
      },
    });
    const calls: Array<[string, unknown]> = [
      ["memory/list", { botId }],
      ["memory/budget", { botId }],
      ["memory/exportMarkdown", { botId }],
      ["memory/update", { documentId: document.id, content: "Changed", expectedRevision: 0 }],
      ["memory/remove", { documentId: document.id }],
      ["scratchpad/list", { botId }],
      ["scratchpad/create", { botId, title: "Changed", notes: "", status: "todo" }],
      ["scratchpad/update", { itemId: item.id, title: "Changed" }],
      ["scratchpad/remove", { itemId: item.id }],
    ];
    for (const person of ["R", "C"] as const) {
      for (const [path, input] of calls)
        expect((await raw(person, path, input)).status, `${person}:${path}`).toBe(403);
      expect(JSON.stringify(await rpc(person, "memory/list", {}))).not.toContain(content);
      expect(await rpc(person, "memory/exportMarkdown", {})).not.toContain(content);
    }
    expect(JSON.stringify(await rpc("B", "memory/list", { botId }))).toContain(content);
  });

  it("keeps R's activities but closes C's routines, checks and aggregate run list", async () => {
    const routine = await db.routine.create({
      data: {
        spaceId,
        userId: accounts.C.userId,
        botId,
        name: `Invented routine ${tag}`,
        prompt: "Read only",
        crons: ["0 9 * * *"],
        timezone: "UTC",
        active: false,
      },
    });
    const checkId = `${tag}-facet-check`;
    await db.$executeRaw`INSERT INTO koala_checks (id,"spaceId","botId",situation,"expectedRule") VALUES (${checkId},${spaceId},${botId},'Invented','Read only')`;
    // The agent's activities live in its main chat. Earlier cases open personal chats too, and
    // without this filter the row order follows the plan, not the test.
    const thread = await db.thread.findFirstOrThrow({ where: { botId, isPrimary: true } });
    const task = await db.task.create({
      data: {
        spaceId,
        userId: accounts.T.userId,
        botId,
        threadId: thread.id,
        prompt: "Invented activity",
        status: "completed",
      },
    });
    const run = await db.run.create({
      data: {
        spaceId,
        userId: accounts.T.userId,
        botId,
        threadId: thread.id,
        taskId: task.id,
        status: "completed",
        trigger: "user",
        completedAt: new Date(),
      },
    });
    for (const [path, input] of [
      ["routines/list", { botId }],
      ["routines/history", { routineId: routine.id }],
      ["routines/update", { routineId: routine.id, name: "Changed" }],
      ["routines/remove", { routineId: routine.id }],
      ["routines/testRun", { routineId: routine.id }],
      ["koalaChecks/list", { botId }],
      ["koalaChecks/summary", { botId }],
      ["koalaChecks/result", { checkId }],
      ["koalaChecks/remove", { checkId }],
    ] as Array<[string, unknown]>)
      expect((await raw("C", path, input)).status, path).toBe(403);
    expect(JSON.stringify(await rpc("C", "runs/list", { filter: "recent" }))).not.toContain(run.id);
    expect(
      JSON.stringify(await rpc("C", "routines/listForMentions", { botIds: [botId] })),
    ).not.toContain(routine.id);
    expect(JSON.stringify(await rpc("C", "search/query", { q: routine.name }))).not.toContain(
      routine.id,
    );
    expect((await rpc("C", "bootstrap", { botId })).routines).toEqual([]);
    expect(JSON.stringify((await rpc("R", "bootstrap", { botId })).routines)).toContain(routine.id);
    expect(JSON.stringify(await rpc("R", "routines/list", { botId }))).toContain(routine.id);
    expect(JSON.stringify(await rpc("R", "runs/list", { filter: "recent" }))).toContain(run.id);
    expect((await raw("R", "koalaChecks/list", { botId })).status).toBe(200);
  });

  it("does not let account export recover instructions or memory of a formerly owned limited agent", async () => {
    const agent = await makeBot("Formerly owned");
    const secret = `invented-former-secret-${tag}`;
    await db.bot.update({
      where: { id: agent },
      data: { userId: accounts.R.userId, instructions: secret },
    });
    await grant(`${tag}-former-access`, "user", accounts.R.userId, "limited", respond, agent);
    await db.memoryDocument.create({
      data: {
        spaceId,
        userId: accounts.R.userId,
        botId: agent,
        scope: "bot",
        path: "former.md",
        content: secret,
      },
    });
    const source = await readAccountExport(handles.prisma, accounts.R.userId);
    const records = [];
    for await (const row of source.spaces.find((space) => space.id === spaceId)!.records())
      records.push(row);
    expect(JSON.stringify(records)).not.toContain(secret);
    expect(records.some((row) => row.type === "bot" && row.id === agent)).toBe(false);
  });
  it.each(["owner", "owner_and_admins"] as const)(
    "independent review: keeps %s oversight explicit, dated and read-only",
    async (policy) => {
      const { createThreadMessage } = await import("@rakazo/db");
      const agent = await makeBot(`Oversight ${policy}`);
      await grant(`${tag}-oversight-${policy}`, "user", accounts.B.userId, "full", null, agent);
      await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
      const { threadId } = await rpc<{ threadId: string }>("B", "koalaChats/create", {
        botId: agent,
        clientNonce: `oversight-${policy}`,
      });
      const before = `earlier-${policy}-${tag}`;
      const after = `later-${policy}-${tag}`;
      try {
        await createThreadMessage(db, {
          threadId,
          role: "user",
          authorUserId: accounts.B.userId,
          blocks: [{ kind: "text", text: before }],
        });
        await rpc("T", "koalaAccess/privacySet", { policy });
        // Keep invented timestamps ordered across the host and the disposable database clocks.
        await db.$executeRaw`SELECT pg_sleep(0.02)`;
        const message = await createThreadMessage(db, {
          threadId,
          role: "user",
          authorUserId: accounts.B.userId,
          blocks: [{ kind: "text", text: after }],
        });
        const boundary = await db.$queryRaw<
          Array<{ created: Date; since: Date; allowed: boolean }>
        >`
          SELECT m."createdAt" AS created,koala_chats_privacy_since(${spaceId},${accounts.T.userId}) AS since,
            koala_can_read_thread(${threadId},${accounts.T.userId}) AS allowed FROM messages m WHERE m.id=${message.id}`;
        expect.soft(boundary[0]?.allowed, JSON.stringify(boundary)).toBe(true);
        for (const status of ["running", "completed"]) {
          const task = await db.task.create({
            data: {
              spaceId,
              botId: agent,
              threadId,
              userId: accounts.B.userId,
              prompt: after,
              status,
            },
          });
          await db.run.create({
            data: {
              spaceId,
              botId: agent,
              threadId,
              userId: accounts.B.userId,
              taskId: task.id,
              status,
              trigger: "user",
              sourceMessageId: message.id,
            },
          });
        }
        for (const person of ["T", "A"] as const) {
          for (const [route, input] of [
            ["search/query", { q: after }],
            ["awaySummary/get", {}],
            ["runs/list", { filter: "recent" }],
            ["runs/list", { filter: "active" }],
            ["personCalls/unread", {}],
            ["bots/list", {}],
          ] as const) {
            const response = await raw(person, route, input);
            expect.soft(response.status, `${person}:${route}`).toBe(200);
            expect
              .soft(JSON.stringify(await response.json()), `${person}:${route}`)
              .not.toContain(after);
          }
          const overview = await rpc<{ chats: Array<{ threadId: string; unread: boolean }> }>(
            person,
            "koalaChats/list",
            {},
          );
          expect(overview.chats.find((chat) => chat.threadId === threadId)?.unread ?? false).toBe(
            false,
          );
        }
        expect(
          (await rpc<{ reads: unknown[] }>("B", "koalaChats/traces", { threadId })).reads,
        ).toEqual([]);
        for (const person of ["T", "A", "K"] as const) {
          const allowed = person === "T" || (person === "A" && policy === "owner_and_admins");
          const response = await raw(person, "threads/messages", { botId: agent, threadId });
          if (person === "K") {
            const missing = await raw(person, "threads/messages", {
              botId: agent,
              threadId: `missing-${tag}`,
            });
            expect(response.status).toBe(missing.status);
            expect(response.status).not.toBe(200);
          } else expect(response.status, person).toBe(allowed ? 200 : 404);
          const content = JSON.stringify(await response.json());
          expect(content).not.toContain(before);
          if (allowed) expect(content).toContain(after);
          else expect(content).not.toContain(after);
        }
        const traces = await rpc<{ reads: Array<{ readerUserId: string }> }>(
          "B",
          "koalaChats/traces",
          { threadId },
        );
        expect(traces.reads.map((read) => read.readerUserId).sort()).toEqual(
          (policy === "owner"
            ? [accounts.T.userId]
            : [accounts.T.userId, accounts.A.userId]
          ).sort(),
        );
        expect
          .soft(
            (
              await raw("T", "threads/answer", {
                botId: agent,
                threadId,
                messageId: message.id,
                runId: `missing-${tag}`,
                answer: "Forbidden",
              })
            ).status,
          )
          .toBe(403);
        const artifact = await db.artifact.create({
          data: {
            spaceId,
            botId: agent,
            userId: accounts.B.userId,
            name: "Invented.txt",
            mimeType: "text/plain",
            size: 1,
            hash: "invented",
            storageKey: `invented-${tag}-${policy}`,
          },
        });
        await db.$executeRaw`INSERT INTO koala_chats_artifacts ("threadId","artifactId","messageId") VALUES (${threadId},${artifact.id},${message.id})`;
        expect
          .soft((await raw("T", "artifacts/remove", { artifactId: artifact.id })).status)
          .toBe(403);
        expect.soft(await db.artifact.findUnique({ where: { id: artifact.id } })).not.toBeNull();
        await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
        expect((await raw("T", "threads/messages", { botId: agent, threadId })).status).toBe(404);
      } finally {
        await db.bot.delete({ where: { id: agent } });
        await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
      }
    },
    120_000,
  );

  it("independent review: lets a shared recipient write but never clear the owner's chat", async () => {
    const agent = await makeBot("Clear ownership");
    await grant(`${tag}-clear-B`, "user", accounts.B.userId, "full", null, agent);
    await grant(`${tag}-clear-R`, "user", accounts.R.userId, "limited", respond, agent);
    const { threadId } = await rpc<{ threadId: string }>("B", "koalaChats/create", {
      botId: agent,
      clientNonce: "clear-ownership",
    });
    try {
      await rpc("B", "koalaChats/setSharing", {
        threadId,
        version: 0,
        recipients: [{ kind: "user", id: accounts.R.userId }],
      });
      expect((await raw("R", "threads/clear", { botId: agent, threadId })).status).toBe(403);
      expect((await raw("B", "threads/clear", { botId: agent, threadId })).status).toBe(200);
      const primary = await db.thread.findFirstOrThrow({
        where: { botId: agent, isPrimary: true },
      });
      expect((await raw("B", "threads/clear", { botId: agent, threadId: primary.id })).status).toBe(
        403,
      );
      expect((await raw("A", "threads/clear", { botId: agent, threadId: primary.id })).status).toBe(
        200,
      );
    } finally {
      await db.bot.delete({ where: { id: agent } });
    }
  });

  it("keeps private chat RPCs and aggregates closed, then runs shared work with each sender's boundaries", async () => {
    const { createThreadMessage } = await import("@rakazo/db");
    const { koalaRunToolRefusal } = await import("../../adapters/src/koala-access-execution.js");
    const agent = await makeBot("Private matrix agent");
    await grant(`${tag}-chat-full`, "user", accounts.B.userId, "full", null, agent);
    await grant(`${tag}-chat-draft`, "user", accounts.R.userId, "limited", respond, agent);
    await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
    const { threadId } = await rpc<{ threadId: string }>("B", "koalaChats/create", {
      botId: agent,
      clientNonce: `matrix-${tag}`,
    });
    const text = `private-matrix-${tag}`;
    try {
      const message = await createThreadMessage(db, {
        threadId,
        role: "user",
        authorUserId: accounts.B.userId,
        blocks: [{ kind: "text", text }],
      });
      for (const person of ["T", "A", "R", "C", "D", "E", "X"] as const) {
        const company = person === "X" ? accounts.X.spaceId : spaceId;
        for (const [route, input] of [
          ["threads/head", { botId: agent }],
          ["threads/get", { botId: agent }],
          ["threads/messages", { botId: agent }],
          ["koalaChats/open", {}],
          ["koalaChats/sharing", {}],
          ["koalaChats/traces", {}],
        ] as const) {
          const denied = await raw(person, route, { ...input, threadId }, company);
          const missing = await raw(
            person,
            route,
            { ...input, threadId: `missing-${tag}` },
            company,
          );
          expect(denied.status, `${person}:${route}`).toBe(404);
          expect(await denied.json(), `${person}:${route}`).toEqual(await missing.json());
        }
        for (const [route, input] of [
          ["koalaChats/list", {}],
          ["search/query", { q: text }],
          ["awaySummary/get", {}],
          ["runs/list", { filter: "recent" }],
          ["personCalls/unread", {}],
        ] as const)
          expect(
            JSON.stringify(await rpc(person, route, input, company)),
            `${person}:${route}`,
          ).not.toContain(text);
        const source = await readAccountExport(handles.prisma, accounts[person].userId);
        const records = [];
        for (const company of source.spaces)
          for await (const row of company.records()) records.push(row);
        expect(JSON.stringify(records), `${person}:export`).not.toContain(text);
      }
      await rpc("B", "koalaChats/setSharing", {
        threadId,
        version: 0,
        recipients: [{ kind: "user", id: accounts.R.userId }],
      });
      expect(
        JSON.stringify(await rpc("R", "threads/messages", { botId: agent, threadId })),
      ).toContain(text);
      expect(JSON.stringify(await rpc("R", "search/query", { q: text }))).toContain(threadId);
      for (const person of ["B", "R"] as const) {
        const scope = {
          spaceId,
          userId: accounts[person].userId,
          botId: agent,
          threadId,
          trigger: "user",
        };
        const denied = await runAsSystem("verify shared-chat sender action boundaries", () =>
          koalaRunToolRefusal(handles.prisma, scope, "send_email", {}),
        );
        expect(denied === null, person).toBe(person === "B");
        if (person === "R") expect(JSON.stringify(denied)).toContain("prepare a draft instead");
      }
      await rpc("R", "koalaChats/leave", { threadId });
      expect((await raw("R", "threads/messages", { botId: agent, threadId })).status).toBe(404);
      const view = await rpc<{ chat: { version: number } }>("B", "koalaChats/sharing", {
        threadId,
      });
      await rpc("B", "koalaChats/setSharing", {
        threadId,
        version: view.chat.version,
        recipients: [{ kind: "user", id: accounts.R.userId }],
        readdUserIds: [accounts.R.userId],
      });
      expect(
        JSON.stringify(await rpc("R", "threads/messages", { botId: agent, threadId })),
      ).toContain(message.id);
      await db.$executeRaw`UPDATE koala_access_grants SET level='hidden' WHERE id=${`${tag}-chat-full`}`;
      expect(
        JSON.stringify(await rpc("B", "threads/messages", { botId: agent, threadId })),
      ).toContain(text);
      expect(
        (await raw("B", "threads/send", { botId: agent, threadId, text: "Forbidden new work" }))
          .status,
      ).toBe(403);
      expect((await raw("B", "bots/get", { botId: agent })).status).toBe(404);
    } finally {
      await db.bot.delete({ where: { id: agent } });
      await rpc("T", "koalaAccess/privacySet", { policy: "nobody" });
    }
  }, 120_000);
});
