import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor, KoalaChatSummary, KoalaDeletedChat } from "@rakazo/contracts";
import { koalaPurgeDeletedChats } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, nome e ruolo e chat nella barra (21/11/2026), approved by the owner. On the
 * restricted PostgreSQL role, with invented people and agents:
 * - an agent's role is saved when it is made and changed from its card, and an agent without one
 *   works as before;
 * - each person pins, archives or moves a chat only for themselves;
 * - «Elimina»: who opened the chat (or an administrator) deletes it for everyone, nobody reads it
 *   any more, it can be restored for 30 days and is then removed; anyone else only hides it.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56691";
type Person = { cookie: string; actor: Actor };
type Bot = { id: string; name: string; koalaRole?: string };

(available ? describe : describe.skip)("Koala agent role and chats in the sidebar", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let admin: Person;
  let member: Person;
  let directory: string;
  let agent: Bot;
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
  const open = async (person: Person) =>
    (
      await rpc<{ threadId: string }>(person, "koalaChats/create", {
        botId: agent.id,
        clientNonce: randomUUID(),
      })
    ).threadId;
  const list = (person: Person) =>
    rpc<{ chats: KoalaChatSummary[] }>(person, "koalaChats/list", {}).then((view) => view.chats);
  const chatOf = async (person: Person, threadId: string) =>
    (await list(person)).find((chat) => chat.threadId === threadId);
  const share = async (person: Person, threadId: string, userIds: string[]) => {
    const view = await rpc<{ chat: { version: number } }>(person, "koalaChats/sharing", {
      threadId,
    });
    await rpc(person, "koalaChats/setSharing", {
      threadId,
      version: view.chat.version,
      recipients: userIds.map((id) => ({ kind: "user", id })),
    });
  };
  /** Whether the person can read the chat's messages through the app. */
  const readsMessages = (person: Person, threadId: string) =>
    rpc(person, "threads/get", { botId: agent.id, threadId }).then(
      () => true,
      () => false,
    );

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-name-role-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-name-role-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    admin = await signup("Gino Inventato");
    member = await signup("Ada Inventata");
    await join(admin);
    await join(member);
    await db().$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${admin.actor.userId})`;
    agent = await rpc<Bot>(owner, "bots/create", {
      name: "Giulia",
      koalaRole: "Designer",
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
    await db().$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level)
      VALUES (${`${agent.id}-everyone`},${owner.actor.spaceId},${agent.id},'everyone','full')`;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("saves the role when the agent is made and changes it from the card", async () => {
    expect(agent.koalaRole).toBe("Designer");
    const row = await db().bot.findUniqueOrThrow({ where: { id: agent.id } });
    expect(row.koalaRole).toBe("Designer");
    const updated = await rpc<Bot>(owner, "bots/update", {
      botId: agent.id,
      koalaRole: "Grafica",
    });
    expect(updated.koalaRole).toBe("Grafica");
    const bots = await rpc<Bot[]>(owner, "bots/list", {});
    expect(bots.find((bot) => bot.id === agent.id)?.koalaRole).toBe("Grafica");
    // A role is one short line: a second line or a long text is refused.
    await expect(
      rpc(owner, "bots/update", { botId: agent.id, koalaRole: "Uno\nDue" }),
    ).rejects.toThrow();
    await expect(
      rpc(owner, "bots/update", { botId: agent.id, koalaRole: "x".repeat(61) }),
    ).rejects.toThrow();
    await rpc(owner, "bots/update", { botId: agent.id, koalaRole: "Designer" });
  });

  it("refuses a role change from someone who cannot change the agent", async () => {
    // Decision of the direction (21/11/2026): a member uses the agent (here with full access) but
    // does not change its name or role; the card does not offer it and the server refuses it.
    await expect(
      rpc(member, "bots/update", { botId: agent.id, koalaRole: "Ruolo non suo" }),
    ).rejects.toThrow();
    await expect(
      rpc(member, "bots/update", { botId: agent.id, name: "Nome non suo" }),
    ).rejects.toThrow();
    const row = await db().bot.findUniqueOrThrow({ where: { id: agent.id } });
    expect(row.koalaRole).toBe("Designer");
    expect(row.name).toBe("Giulia");
  });

  it("keeps an agent without a role working as before", async () => {
    const plain = await rpc<Bot>(owner, "bots/create", {
      name: "Agente Senza Ruolo",
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
    expect(plain.koalaRole).toBe("");
    const row = await db().bot.findUniqueOrThrow({ where: { id: plain.id } });
    expect(row.koalaRole).toBe("");
    await expect(
      rpc(owner, "koalaChats/create", { botId: plain.id, clientNonce: randomUUID() }),
    ).resolves.toBeTruthy();
  });

  it("pins, archives and moves a chat only for the person who does it", async () => {
    const threadId = await open(owner);
    await share(owner, threadId, [member.actor.userId]);
    const section = await rpc<{ id: string }>(owner, "botSections/create", {
      name: "Clienti",
      botId: agent.id,
    });
    await rpc(owner, "koalaChats/place", { threadId, pinned: true });
    await rpc(owner, "koalaChats/place", { threadId, sectionId: section.id });
    let mine = await chatOf(owner, threadId);
    expect(mine?.pinnedAt).toBeTruthy();
    expect(mine?.sectionId).toBe(section.id);
    expect(mine?.archived).toBe(false);
    // The member sees the shared chat as before: no pin, no section.
    const theirs = await chatOf(member, threadId);
    expect(theirs?.pinnedAt ?? null).toBeNull();
    expect(theirs?.sectionId ?? null).toBeNull();
    // Another person's section is refused.
    const memberSection = await db().botSection.create({
      data: { spaceId: owner.actor.spaceId, userId: member.actor.userId, name: "Mie" },
    });
    await expect(
      rpc(owner, "koalaChats/place", { threadId, sectionId: memberSection.id }),
    ).rejects.toThrow();
    await rpc(owner, "koalaChats/place", { threadId, archived: true, pinned: false });
    mine = await chatOf(owner, threadId);
    expect(mine?.archived).toBe(true);
    expect(mine?.pinnedAt ?? null).toBeNull();
    expect(mine?.sectionId).toBe(section.id);
    await rpc(owner, "koalaChats/place", { threadId, archived: false, sectionId: null });
    mine = await chatOf(owner, threadId);
    expect(mine?.archived).toBe(false);
    expect(mine?.sectionId ?? null).toBeNull();
    // A person reads only their own places, also on the restricted role.
    const places = await handles.prisma.$queryRaw<Array<{ userId: string }>>`
      SELECT "userId" FROM koala_chats_places WHERE "threadId"=${threadId}`;
    expect(places).toEqual([]);
  });

  it("deletes a chat for everyone, restores it within 30 days and then removes it", async () => {
    const threadId = await open(owner);
    await share(owner, threadId, [member.actor.userId]);
    expect((await chatOf(owner, threadId))?.canDelete).toBe(true);
    expect((await chatOf(member, threadId))?.canDelete).toBe(false);
    // A private chat is not the administrator's to see (the last test shares one with them).
    expect(await chatOf(admin, threadId)).toBeUndefined();
    expect(await readsMessages(member, threadId)).toBe(true);

    await expect(rpc(owner, "koalaChats/remove", { threadId })).resolves.toEqual({
      outcome: "deleted",
    });
    // Gone for everyone, in the list and in the reading of its messages.
    expect(await chatOf(owner, threadId)).toBeUndefined();
    expect(await chatOf(member, threadId)).toBeUndefined();
    expect(await readsMessages(member, threadId)).toBe(false);
    expect(await readsMessages(owner, threadId)).toBe(false);

    // In «Eliminati di recente» of who opened it, not of who only received it.
    const trash = await rpc<{ chats: KoalaDeletedChat[] }>(owner, "koalaChats/deleted", {});
    const entry = trash.chats.find((chat) => chat.threadId === threadId);
    expect(entry?.deletedByName).toBe("Marta Inventata");
    expect(Date.parse(entry!.purgeAt) - Date.parse(entry!.deletedAt)).toBe(30 * 86_400_000);
    const memberTrash = await rpc<{ chats: KoalaDeletedChat[] }>(member, "koalaChats/deleted", {});
    expect(memberTrash.chats.some((chat) => chat.threadId === threadId)).toBe(false);
    await expect(rpc(member, "koalaChats/restore", { threadId })).rejects.toThrow();

    await rpc(owner, "koalaChats/restore", { threadId });
    expect(await chatOf(owner, threadId)).toBeTruthy();
    expect(await chatOf(member, threadId)).toBeTruthy();
    expect(await readsMessages(member, threadId)).toBe(true);

    // Past 30 days the purge removes it, with its thread.
    await rpc(owner, "koalaChats/remove", { threadId });
    await db().$executeRaw`UPDATE koala_chats SET "deletedAt"=clock_timestamp()-interval '31 days'
      WHERE "threadId"=${threadId}`;
    await expect(rpc(owner, "koalaChats/restore", { threadId })).rejects.toThrow();
    expect(await koalaPurgeDeletedChats(handles.prisma)).toBeGreaterThanOrEqual(1);
    expect(await db().thread.findUnique({ where: { id: threadId } })).toBeNull();
  });

  it("only hides a chat for someone who did not open it", async () => {
    const threadId = await open(owner);
    await share(owner, threadId, [member.actor.userId]);
    await expect(rpc(member, "koalaChats/remove", { threadId })).resolves.toEqual({
      outcome: "hidden",
    });
    expect((await chatOf(member, threadId))?.archived).toBe(true);
    // For the owner nothing changed.
    const theirs = await chatOf(owner, threadId);
    expect(theirs?.archived).toBe(false);
    expect(await readsMessages(owner, threadId)).toBe(true);
  });

  it("lets a company administrator delete a chat they can see", async () => {
    const threadId = await open(member);
    // A private chat of the member is not the administrator's to see, nor to delete.
    expect(await chatOf(admin, threadId)).toBeUndefined();
    await expect(rpc(admin, "koalaChats/remove", { threadId })).rejects.toThrow();
    await share(member, threadId, [admin.actor.userId]);
    expect((await chatOf(admin, threadId))?.canDelete).toBe(true);
    await expect(rpc(admin, "koalaChats/remove", { threadId })).resolves.toEqual({
      outcome: "deleted",
    });
    expect(await chatOf(member, threadId)).toBeUndefined();
    const trash = await rpc<{ chats: KoalaDeletedChat[] }>(member, "koalaChats/deleted", {});
    expect(trash.chats.some((chat) => chat.threadId === threadId)).toBe(true);
    await rpc(member, "koalaChats/restore", { threadId });
    expect(await chatOf(member, threadId)).toBeTruthy();
  });
});
