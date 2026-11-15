import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor, PersonCall } from "@rakazo/contracts";
import { runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";
import { asSystem } from "./system-db.js";

const available = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const origin = "http://127.0.0.1:56645";
(available ? describe : describe.skip)("Koala person calls through authenticated RPC", () => {
  let handles: Awaited<ReturnType<typeof createApp>>;
  let owner: { cookie: string; actor: Actor };
  let peer: { cookie: string; actor: Actor };
  let outsider: { cookie: string; actor: Actor };
  let groupId: string;
  let agentIds: string[];
  let directory: string;
  const notices = vi.fn(async () => undefined);
  async function rpc<T>(
    cookie: string,
    route: string,
    input: unknown = {},
    spaceId?: string,
  ): Promise<T> {
    const response = await handles.app.request(`/rpc/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin,
        cookie,
        ...(spaceId ? { "x-rakazo-space-id": spaceId } : {}),
      },
      body: JSON.stringify({ json: input }),
    });
    const result = (await response.json()) as { json: T };
    if (response.status >= 400)
      throw new Error(`${route} ${response.status}: ${JSON.stringify(result)}`);
    return result.json;
  }
  async function signup(name: string) {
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
    return { cookie, actor: await rpc<Actor>(cookie, "me") };
  }
  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "koala-call-rpc-"));
    const { createApp } = await import("@rakazo/api/app");
    handles = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-person-call-key",
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      composio: new ComposioConnector({ client: new FakeComposioClient() }),
      notifications: { send: notices } as never,
    });
    owner = await signup("Anna");
    peer = await signup("Ada");
    outsider = await signup("Ada");
    const db = asSystem(handles.prisma);
    const space = await db.space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    await db.member.create({
      data: {
        id: randomUUID(),
        organizationId: space.organizationId,
        userId: peer.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await db.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId: peer.actor.userId } },
      update: {},
      create: {
        id: randomUUID(),
        organizationId: space.organizationId,
        spaceId: space.id,
        userId: peer.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    agentIds = [];
    for (const name of ["Ada", "Bea"]) {
      const bot = await rpc<{ id: string }>(owner.cookie, "bots/create", {
        name,
        title: "",
        description: "",
        instructions: "",
        notifyOnFinish: true,
      });
      agentIds.push(bot.id);
    }
    const group = await rpc<{ id: string }>(owner.cookie, "groups/create", {
      name: "Progetto",
      botIds: agentIds,
    });
    groupId = group.id;
  }, 60_000);
  afterAll(async () => {
    await handles?.stop();
    rmSync(directory, { recursive: true, force: true });
  });
  it("saves a person-only group message without runs, deduplicates retries, decorates for everyone, and clears the marker on read", async () => {
    const input = {
      groupId,
      text: "@Ada ciao",
      clientNonce: randomUUID(),
      mentions: [
        { kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] },
        { kind: "user", id: owner.actor.userId },
        { kind: "user", id: outsider.actor.userId },
      ],
    };
    const first = await rpc<{ runIds: string[]; seq: number }>(owner.cookie, "threads/send", input);
    expect(first.runIds).toEqual([]);
    expect(await rpc(owner.cookie, "threads/send", input)).toEqual(first);
    const db = asSystem(handles.prisma);
    const message = await db.message.findFirstOrThrow({
      where: { clientNonce: input.clientNonce },
    });
    expect(await db.run.count({ where: { sourceMessageId: message.id } })).toBe(0);
    const rows = await rpc<PersonCall[]>(owner.cookie, "personCalls/list", {
      threadId: message.threadId,
      messageIds: [message.id],
    });
    expect(rows).toEqual([
      { messageId: message.id, userId: peer.actor.userId, ranges: [{ start: 0, end: 4 }] },
    ]);
    expect(
      await rpc(
        peer.cookie,
        "personCalls/list",
        { threadId: message.threadId, messageIds: [message.id] },
        owner.actor.spaceId,
      ),
    ).toEqual(rows);
    expect(
      await rpc(outsider.cookie, "personCalls/list", {
        threadId: message.threadId,
        messageIds: [message.id],
      }),
    ).toEqual([]);
    expect(await rpc(peer.cookie, "personCalls/unread", {}, owner.actor.spaceId)).toEqual([
      expect.objectContaining({ groupId }),
    ]);
    await rpc(peer.cookie, "threads/markRead", { groupId }, owner.actor.spaceId);
    expect(await rpc(peer.cookie, "personCalls/unread", {}, owner.actor.spaceId)).toEqual([]);
    expect(
      await runAsTenant(
        { spaceId: outsider.actor.spaceId, userId: outsider.actor.userId },
        () => handles.prisma.$queryRaw`SELECT * FROM koala_person_calls`,
      ),
    ).toEqual([]);
    await vi.waitFor(() =>
      expect(
        notices.mock.calls.some(
          (call) =>
            (call as unknown as [{ title: string }])[0].title === "Anna ti ha chiamato in Progetto",
        ),
      ).toBe(true),
    );
  });
  it.each(["mixed", "unnamed", "invalid", "direct"])(
    "preserves agent routing for %s messages",
    async (scenario) => {
      await rpc(owner.cookie, "threads/stop", { groupId });
      const person = { kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] };
      const input = {
        ...(scenario === "direct" ? { botId: agentIds[0] } : { groupId }),
        text: scenario === "mixed" ? "@Ada @Bea" : scenario === "direct" ? "@Ada ciao" : "Ciao",
        clientNonce: randomUUID(),
        mentions:
          scenario === "mixed"
            ? [person, { kind: "bot", id: agentIds[1] }]
            : scenario === "direct"
              ? [person]
              : scenario === "invalid"
                ? [
                    { kind: "user", id: outsider.actor.userId },
                    { kind: "user", id: owner.actor.userId },
                  ]
                : [],
      };
      const receipt = await rpc<{ runIds: string[] }>(owner.cookie, "threads/send", input);
      const runs = await asSystem(handles.prisma).run.findMany({
        where: { id: { in: receipt.runIds } },
        select: { botId: true },
      });
      expect(runs.map((run) => run.botId).sort()).toEqual(
        (scenario === "direct" ? [agentIds[0]] : scenario === "mixed" ? [agentIds[1]] : agentIds)
          .slice()
          .sort(),
      );
    },
  );
});
