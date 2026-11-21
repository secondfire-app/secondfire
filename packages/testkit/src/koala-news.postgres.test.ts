import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor, KoalaNewsEntry } from "@rakazo/contracts";
import { KoalaNewsPublishInputSchema } from "@rakazo/contracts";
import { koalaNewsPublish, runAsSystem } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the board through the app, on the restricted
 * PostgreSQL role, with invented people. Every person reads it with their own marks; nobody but
 * the operator and Johnny's account writes it; an agent's turn finds the recent entries in its
 * system context and their full text with read_news.
 */
const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56691";
type Person = { cookie: string; actor: Actor };

(available ? describe : describe.skip)("Koala news board through the app", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: Person;
  let member: Person;
  let johnny: Person;
  let directory: string;
  let agentId: string;
  const prefix = `prova-app-${randomUUID().slice(0, 8)}`;
  const db = () => asSystem(handles.prisma);

  async function call(person: Person, route: string, input: unknown = {}) {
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
    return { status: response.status, body: ((await response.json()) as { json: unknown }).json };
  }
  async function rpc<T>(person: Person, route: string, input: unknown = {}): Promise<T> {
    const { status, body } = await call(person, route, input);
    if (status >= 400) throw new Error(`${route} ${status}: ${JSON.stringify(body)}`);
    return body as T;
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
  const publish = (name: string, title: string, summary: string) =>
    runAsSystem("test fixture: the operator publishes", () =>
      koalaNewsPublish(
        handles.prisma,
        KoalaNewsPublishInputSchema.parse({
          key: `${prefix}:${name}`,
          title,
          summary,
          text: `Per le persone e per gli agenti: ${title}.`,
          howTo: `Esempio: «${title}».`,
        }),
        { kind: "operator" },
      ),
    );
  const mine = (entries: KoalaNewsEntry[]) =>
    entries.filter((entry) => entry.key.startsWith(prefix));

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-news-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-news-board-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      koalaJohnnyEnabled: true,
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
    });
    owner = await signup("Marta Inventata");
    member = await signup("Ada Inventata");
    johnny = await signup("Johnny Inventato");
    await join(member);
    await join(johnny);
    await db().$executeRaw`INSERT INTO koala_company_admins ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${johnny.actor.userId})`;
    const bot = await rpc<{ id: string }>(owner, "bots/create", {
      name: "Assistente",
      title: "",
      description: "",
      instructions: "",
      notifyOnFinish: false,
    });
    agentId = bot.id;
    await handles.awaitIdle?.();
  }, 90_000);
  afterAll(async () => {
    if (handles) await db().$executeRaw`DELETE FROM koala_news WHERE "key" LIKE ${`${prefix}:%`}`;
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  it("shows every person the board with their own dots, once in the card", async () => {
    const written = await publish("chat", "Chat condivisa", "Una chat che vedono anche i colleghi");
    const list = await rpc<{ entries: KoalaNewsEntry[]; unread: number }>(member, "koalaNews/list");
    expect(mine(list.entries)).toEqual([
      expect.objectContaining({ id: written.id, title: "Chat condivisa", read: false }),
    ]);
    const before = (await rpc<{ unread: number }>(member, "koalaNews/unread")).unread;
    expect(before).toBeGreaterThan(0);
    const card = await rpc<{ entries: KoalaNewsEntry[] }>(member, "koalaNews/card");
    expect(mine(card.entries).map((entry) => entry.id)).toEqual([written.id]);
    expect(
      mine((await rpc<{ entries: KoalaNewsEntry[] }>(member, "koalaNews/card")).entries),
    ).toEqual([]);
    const left = await rpc<{ unread: number }>(member, "koalaNews/markRead", { ids: [written.id] });
    expect(left.unread).toBe(before - 1);
    const read = await rpc<KoalaNewsEntry>(member, "koalaNews/get", { id: written.id });
    expect(read).toMatchObject({ read: true, howTo: "Esempio: «Chat condivisa»." });
    // The owner's dot is still there.
    const ownerView = await rpc<KoalaNewsEntry>(owner, "koalaNews/get", { id: written.id });
    expect(ownerView.read).toBe(false);
    expect((await call(member, "koalaNews/get", { id: randomUUID() })).status).toBe(404);
  });

  it("lets only Johnny's account write through koalaJohnny/publishNews", async () => {
    const entry = {
      key: `${prefix}:johnny`,
      title: "Avviso di Johnny",
      summary: "Una riga",
      text: "Testo inventato.",
    };
    // A member is not a manager; the owner manages but is not Johnny.
    expect((await call(member, "koalaJohnny/publishNews", entry)).status).toBe(403);
    expect((await call(owner, "koalaJohnny/publishNews", entry)).status).toBe(403);
    // Johnny's account becomes Johnny's by following the cases, as the bridge does.
    await db().$executeRaw`INSERT INTO koala_support_people ("spaceId","userId")
      VALUES (${owner.actor.spaceId},${johnny.actor.userId}) ON CONFLICT DO NOTHING`;
    const written = await rpc<{ ok: true; id: string; created: boolean }>(
      johnny,
      "koalaJohnny/publishNews",
      entry,
    );
    expect(written.created).toBe(true);
    const again = await rpc<{ id: string; created: boolean }>(johnny, "koalaJohnny/publishNews", {
      ...entry,
      title: "Avviso di Johnny, corretto",
    });
    expect(again).toMatchObject({ id: written.id, created: false });
    const seen = await rpc<KoalaNewsEntry>(member, "koalaNews/get", { id: written.id });
    expect(seen.title).toBe("Avviso di Johnny, corretto");
    // An outside address is not an image of the board.
    expect(
      (
        await call(johnny, "koalaJohnny/publishNews", {
          ...entry,
          key: `${prefix}:immagine`,
          images: [{ src: "https://example.com/x.png", alt: "Esterna" }],
        })
      ).status,
    ).toBe(400);
  });

  it("tells every agent the recent news in its context and reads it in full with read_news", async () => {
    await publish("agenti", "Team di agenti", "Un reparto di agenti con un capo");
    const { threadId } = await rpc<{ threadId: string }>(owner, "koalaChats/create", {
      botId: agentId,
      clientNonce: randomUUID(),
    });
    const receipt = await rpc<{ runIds: string[] }>(owner, "threads/send", {
      botId: agentId,
      threadId,
      text: "Che cosa c'è di nuovo in Koala?",
      clientNonce: randomUUID(),
    });
    await vi.waitFor(
      async () => {
        const runs = await db().run.findMany({ where: { id: { in: receipt.runIds } } });
        expect(runs.map((run) => run.status)).toEqual(receipt.runIds.map(() => "completed"));
      },
      { timeout: 20_000, interval: 100 },
    );
    // What the agent wrote is what its system context said: the board's title and short line.
    const messages = JSON.stringify(
      await rpc<unknown>(owner, "threads/messages", { botId: agentId, threadId }),
    );
    expect(messages).toContain("Team di agenti: Un reparto di agenti con un capo");
    expect(messages).not.toContain("nessuna novità nel contesto");
    const events = await db().event.findMany({
      where: { runId: { in: receipt.runIds }, type: "agent.tool.completed" },
      orderBy: { seq: "asc" },
    });
    const tool = events.find((event) => (event.payload as { name?: string }).name === "read_news");
    expect((tool?.payload as { outcome?: string } | undefined)?.outcome).toBe("succeeded");
  });
});
