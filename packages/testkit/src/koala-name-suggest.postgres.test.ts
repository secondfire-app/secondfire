import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor } from "@rakazo/contracts";
import { suggestKoalaAgentNames } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, nome dalla scheda (22/11/2026), asked by the owner. On the restricted PostgreSQL
 * role, with invented people and agents:
 * - an agent's name is changed only by who may change the agent: the server refuses the others,
 *   as it does for the role;
 * - the names Koala proposes are free in the whole space: the server says which names of its
 *   list are used, also by agents the person does not see and by archived ones, and says nothing
 *   else about them, nor about another space.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56692";
type Person = { cookie: string; actor: Actor };
type Bot = { id: string; name: string; koalaRole?: string };

(available ? describe : describe.skip)("Koala agent name from the card", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let admin: Person;
  let member: Person;
  let stranger: Person;
  let directory: string;
  let shared: Bot;
  let hidden: Bot;
  const db = () => asSystem(handles.prisma);

  async function call(person: Person, route: string, input: unknown = {}) {
    const response = await handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie: person.cookie,
        "x-rakazo-space-id": person.actor.spaceId,
      },
      body: JSON.stringify({ json: input }),
    });
    return { status: response.status, body: (await response.json()) as { json: unknown } };
  }
  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const { status, body } = await call(person, route, input);
    if (status >= 400) throw new Error(`${route} ${status}: ${JSON.stringify(body)}`);
    return body.json as T;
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
  /** Puts the person in the owner's space; from then on they act there. */
  async function join(person: Person): Promise<Person> {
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
    return { ...person, actor: { ...person.actor, spaceId: space.id } };
  }
  const create = (person: Person, name: string) =>
    rpc<Bot>(person, "bots/create", {
      name,
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
  const taken = (person: Person) =>
    rpc<{ names: string[] }>(person, "koalaAgentNames/taken").then((view) => view.names.sort());
  const nameOf = async (bot: Bot) =>
    (await db().bot.findUniqueOrThrow({ where: { id: bot.id } })).name;

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-name-suggest-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-name-suggest-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    stranger = await signup("Ugo Estraneo");
    admin = await join(await signup("Gino Inventato"));
    member = await join(await signup("Ada Inventata"));
    await db().$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${admin.actor.userId})`;
    // «Coordinatore sito web» is for everyone; «Paolo» is the owner's own and nobody else's.
    shared = await create(owner, "Coordinatore sito web");
    hidden = await create(owner, "Paolo");
    await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
      VALUES (${`${shared.id}-everyone`},${owner.actor.spaceId},${shared.id},'everyone','full')`;
    // Another company's space has a «Elena»: it must never count here.
    await create(stranger, "Elena");
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("lets who may change the agent give it a person's name", async () => {
    const renamed = await rpc<Bot>(owner, "bots/update", { botId: shared.id, name: "  Giulia " });
    expect(renamed.name).toBe("Giulia");
    expect(await nameOf(shared)).toBe("Giulia");
    const bots = await rpc<Bot[]>(owner, "bots/list", {});
    expect(bots.find((bot) => bot.id === shared.id)?.name).toBe("Giulia");
  });

  it("lets an administrator of the company rename it too", async () => {
    const renamed = await rpc<Bot>(admin, "bots/update", { botId: shared.id, name: "Giulia Due" });
    expect(renamed.name).toBe("Giulia Due");
    await rpc(owner, "bots/update", { botId: shared.id, name: "Giulia" });
  });

  it("refuses a new name from a member who only uses the agent", async () => {
    // The member reads and uses the agent (full access), and does not rename it.
    const mine = await rpc<Bot[]>(member, "bots/list", {});
    expect(mine.map((bot) => bot.id)).toContain(shared.id);
    const refused = await call(member, "bots/update", { botId: shared.id, name: "Nome non suo" });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(await nameOf(shared)).toBe("Giulia");
  });

  it("refuses a new name for an agent the person does not see, and from another space", async () => {
    const mine = await rpc<Bot[]>(member, "bots/list", {});
    expect(mine.map((bot) => bot.id)).not.toContain(hidden.id);
    for (const person of [member, stranger]) {
      const refused = await call(person, "bots/update", { botId: hidden.id, name: "Preso" });
      expect(refused.status).toBeGreaterThanOrEqual(400);
    }
    expect(await nameOf(hidden)).toBe("Paolo");
  });

  it("refuses an empty name and one that is too long", async () => {
    for (const name of ["", "   ", "x".repeat(81)]) {
      const refused = await call(owner, "bots/update", { botId: shared.id, name });
      expect(refused.status, JSON.stringify(name)).toBeGreaterThanOrEqual(400);
    }
    expect(await nameOf(shared)).toBe("Giulia");
  });

  it("says which list names are used in the whole space, also by agents the person does not see", async () => {
    // The member does not see «Paolo», yet no name Koala proposes to them may be «Paolo».
    expect(await taken(member)).toEqual(["Giulia", "Paolo"]);
    expect(await taken(owner)).toEqual(["Giulia", "Paolo"]);
    for (let seed = 0; seed < 20; seed += 1) {
      const names = suggestKoalaAgentNames({ taken: await taken(member), count: 6 });
      expect(names).not.toContain("Paolo");
      expect(names).not.toContain("Giulia");
    }
  });

  it("says nothing but list names: no job, no surname, no other space", async () => {
    const job = await create(owner, "Legale interno");
    const surname = await create(owner, "Sara Bianchi Riservata");
    const names = await taken(member);
    expect(names).toEqual(["Giulia", "Paolo", "Sara"]);
    expect(JSON.stringify(names)).not.toContain("Bianchi");
    expect(JSON.stringify(names)).not.toContain("Legale");
    // The other company's «Elena» is not counted here, and this space is not counted there.
    expect(names).not.toContain("Elena");
    expect(await taken(stranger)).toEqual(["Elena"]);
    await rpc(owner, "bots/remove", { botId: job.id });
    await rpc(owner, "bots/remove", { botId: surname.id });
  });

  it("keeps the name of an archived agent taken, and frees the one of a renamed agent", async () => {
    const old = await create(owner, "Luca");
    await rpc(owner, "bots/archive", { botId: old.id });
    expect(await taken(member)).toContain("Luca");
    await rpc(owner, "bots/update", { botId: shared.id, name: "Chiara" });
    const names = await taken(member);
    expect(names).toContain("Chiara");
    expect(names).not.toContain("Giulia");
  });

  it("refuses the list of used names to someone who is not signed in", async () => {
    const response = await handles.app.request("/rpc/koalaAgentNames/taken", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ json: {} }),
    });
    expect(response.status).toBe(401);
  });
});
