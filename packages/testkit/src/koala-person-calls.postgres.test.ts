import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ComposioConnector, FakeComposioClient } from "@rakazo/adapters";
import type { createApp } from "@rakazo/api/app";
import type { Actor, PersonCall } from "@rakazo/contracts";
import { createThreadMessageInTransaction, personCallChatIndex, runAsTenant } from "@rakazo/db";
import { grantConnectedKoalaTestModel } from "@rakazo/db/koala-access-fixtures-test-support";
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
      await db.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,level) VALUES (${`${bot.id}-fixture`},${space.id},${bot.id},'everyone','full')`;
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
    expect(first).toMatchObject({ personCallOnly: true, runId: "", taskId: "", runIds: [] });
    expect(await rpc(owner.cookie, "threads/send", input)).toEqual(first);
    const db = asSystem(handles.prisma);
    const message = await db.message.findFirstOrThrow({
      where: { clientNonce: input.clientNonce },
    });
    expect(await db.run.count({ where: { sourceMessageId: message.id } })).toBe(0);
    const event = await db.event.findFirstOrThrow({
      where: {
        threadId: message.threadId,
        type: "thread.message.created",
        payload: { path: ["messageId"], equals: message.id },
      },
    });
    expect(event.botId).toBe(message.threadId);
    expect(event.runId).toBeNull();
    expect(event.payload).toMatchObject({ personCallOnly: true });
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
    // Altro spazio (21/11/2026): another space's chat is «not found», not an empty list.
    await expect(
      rpc(outsider.cookie, "personCalls/list", {
        threadId: message.threadId,
        messageIds: [message.id],
      }),
    ).rejects.toThrow(/personCalls\/list 404/);
    expect(await rpc(outsider.cookie, "personCalls/unread")).toEqual([]);
    expect(
      await personCallChatIndex(handles.prisma, outsider.actor.userId, owner.actor.spaceId),
    ).toEqual([]);
    expect(await rpc(peer.cookie, "personCalls/unread", {}, owner.actor.spaceId)).toEqual([
      expect.objectContaining({ groupId, unread: true }),
    ]);
    await rpc(peer.cookie, "threads/markRead", { groupId }, owner.actor.spaceId);
    expect(await rpc(peer.cookie, "personCalls/unread", {}, owner.actor.spaceId)).toEqual([
      expect.objectContaining({ groupId, unread: false }),
    ]);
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
  it.each(["mixed", "unnamed", "invalid", "direct", "everyone", "reply", "forged"])(
    "preserves agent routing for %s messages",
    async (scenario) => {
      await rpc(owner.cookie, "threads/stop", { groupId });
      const person = { kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] };
      const reply =
        scenario === "reply"
          ? await runAsTenant(owner.actor, () =>
              handles.prisma.$transaction(async (tx) => {
                const thread = await tx.thread.findUniqueOrThrow({ where: { groupId } });
                return createThreadMessageInTransaction(tx, {
                  threadId: thread.id,
                  botId: agentIds[1],
                  role: "bot",
                  blocks: [{ kind: "text", text: "Guarda" }],
                });
              }),
            )
          : undefined;
      const direct =
        scenario === "direct"
          ? await rpc<{ threadId: string }>(owner.cookie, "koalaChats/create", {
              botId: agentIds[0],
              clientNonce: randomUUID(),
            })
          : undefined;
      const input = {
        ...(direct ? { threadId: direct.threadId } : {}),
        ...(reply ? { replyToMessageId: reply.id } : {}),
        ...(scenario === "direct" ? { botId: agentIds[0] } : { groupId }),
        text:
          scenario === "mixed"
            ? "@Ada @Bea"
            : scenario === "everyone"
              ? "@Ada @everyone"
              : scenario === "forged"
                ? "@Bob"
                : ["direct", "reply"].includes(scenario)
                  ? "@Ada ciao"
                  : "Ciao",
        clientNonce: randomUUID(),
        mentions:
          scenario === "mixed"
            ? [person, { kind: "bot", id: agentIds[1] }]
            : ["direct", "reply", "everyone", "forged"].includes(scenario)
              ? [person]
              : scenario === "invalid"
                ? [
                    { kind: "user", id: outsider.actor.userId },
                    { kind: "user", id: owner.actor.userId },
                  ]
                : [],
      };
      if (direct) {
        await expect(rpc(owner.cookie, "threads/send", input)).rejects.toThrow("Share this chat");
        await rpc(owner.cookie, "koalaChats/setSharing", {
          threadId: direct.threadId,
          version: 0,
          recipients: [{ kind: "user", id: peer.actor.userId }],
        });
      }
      const receipt = await rpc<{ runIds: string[] }>(owner.cookie, "threads/send", input);
      const runs = await asSystem(handles.prisma).run.findMany({
        where: { id: { in: receipt.runIds } },
        select: { botId: true },
      });
      const message = await asSystem(handles.prisma).message.findFirstOrThrow({
        where: { clientNonce: input.clientNonce },
      });
      const event = await asSystem(handles.prisma).event.findFirstOrThrow({
        where: {
          threadId: message.threadId,
          type: "thread.message.created",
          payload: { path: ["messageId"], equals: message.id },
        },
      });
      expect(event.payload).not.toHaveProperty("personCallOnly");
      if (scenario === "forged")
        expect(
          await rpc(owner.cookie, "personCalls/list", {
            threadId: message.threadId,
            messageIds: [message.id],
          }),
        ).toEqual([]);
      expect(runs.map((run) => run.botId).sort()).toEqual(
        (scenario === "direct"
          ? [agentIds[0]]
          : ["mixed", "reply"].includes(scenario)
            ? [agentIds[1]]
            : agentIds
        )
          .slice()
          .sort(),
      );
    },
  );
  it("sends no personal notice when every range for that recipient overlaps a saved call", async () => {
    const db = asSystem(handles.prisma);
    const space = await db.space.findUniqueOrThrow({ where: { id: owner.actor.spaceId } });
    await db.member.create({
      data: {
        id: randomUUID(),
        organizationId: space.organizationId,
        userId: outsider.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    const member = await db.spaceMember.upsert({
      where: { spaceId_userId: { spaceId: space.id, userId: outsider.actor.userId } },
      update: {},
      create: {
        id: randomUUID(),
        organizationId: space.organizationId,
        spaceId: space.id,
        userId: outsider.actor.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    try {
      const nonce = randomUUID();
      await rpc(owner.cookie, "threads/send", {
        groupId,
        text: "@Ada intervalli scartati",
        clientNonce: nonce,
        mentions: [peer, outsider].map((person) => ({
          kind: "user",
          id: person.actor.userId,
          ranges: [{ start: 0, end: 4 }],
        })),
      });
      const message = await db.message.findFirstOrThrow({ where: { clientNonce: nonce } });
      expect(
        await rpc(owner.cookie, "personCalls/list", {
          threadId: message.threadId,
          messageIds: [message.id],
        }),
      ).toEqual([
        { messageId: message.id, userId: peer.actor.userId, ranges: [{ start: 0, end: 4 }] },
      ]);
      const sent = () =>
        (
          notices.mock.calls as unknown as Array<
            [{ title: string; body: string }, { userId: string }]
          >
        ).filter(([notice]) => notice.body.includes("intervalli scartati"));
      await vi.waitFor(() => expect(sent()).toHaveLength(2));
      expect(
        sent().map(([notice, context]) => ({ userId: context.userId, title: notice.title })),
      ).toEqual(
        expect.arrayContaining([
          { userId: peer.actor.userId, title: "Anna ti ha chiamato in Progetto" },
          { userId: outsider.actor.userId, title: "Progetto" },
        ]),
      );
    } finally {
      await db.spaceMember.delete({ where: { id: member.id } });
    }
  });
  it("accepts person-only sends without a model, but rejects a recipient who leaves before the transaction", async () => {
    const { createApp } = await import("@rakazo/api/app");
    const original = handles;
    const noModel = await createApp({
      databaseUrl: process.env.DATABASE_URL!,
      authUrl: origin,
      webOrigin: origin,
      dataDir: directory,
      encryptionKey: "invented-person-call-key",
      sandboxProvider: "fake",
      agentRuntime: "pi",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      deploymentModelConfigured: false,
      mcpAllowPrivateEndpoint: true,
    });
    try {
      handles = noModel;
      const setup = await rpc<{ needsModel: boolean }>(owner.cookie, "me");
      expect(setup.needsModel).toBe(true);
      const receipt = await rpc(owner.cookie, "threads/send", {
        groupId,
        text: "@Ada guarda",
        clientNonce: randomUUID(),
        mentions: [{ kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] }],
      });
      expect(receipt).toMatchObject({ personCallOnly: true, runIds: [] });
      // Departure between route admission and the message transaction must not start model-less agents.
      const db = asSystem(handles.prisma);
      const membership = await db.spaceMember.findUniqueOrThrow({
        where: { spaceId_userId: { spaceId: owner.actor.spaceId, userId: peer.actor.userId } },
      });
      const findGroup = handles.prisma.chatGroup.findFirst.bind(handles.prisma.chatGroup);
      let removed = false;
      const spy = vi.spyOn(handles.prisma.chatGroup, "findFirst").mockImplementationOnce((async (
        args: unknown,
      ) => {
        const result = await findGroup(args as never);
        await db.spaceMember.delete({ where: { id: membership.id } });
        removed = true;
        return result;
      }) as typeof handles.prisma.chatGroup.findFirst);
      const nonce = randomUUID();
      try {
        await expect(
          rpc(owner.cookie, "threads/send", {
            groupId,
            text: "@Ada guarda",
            clientNonce: nonce,
            mentions: [{ kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] }],
          }),
        ).rejects.toThrow("Connect a model");
        expect(removed).toBe(true);
        expect(await db.message.count({ where: { clientNonce: nonce } })).toBe(0);
      } finally {
        spy.mockRestore();
        if (removed) await db.spaceMember.create({ data: membership });
      }

      await expect(
        rpc(owner.cookie, "threads/send", { groupId, text: "Ciao", clientNonce: randomUUID() }),
      ).rejects.toThrow();
      const company = await rpc<{ id: string; modelId?: string }>(owner.cookie, "models/connect", {
        provider: "openai-compatible",
        modelId: "invented-model",
        apiKey: "invented-fixture-key",
        baseUrl: "http://127.0.0.1:59999/v1",
      });
      await grantConnectedKoalaTestModel(handles.prisma, owner.actor, company, agentIds[1]!, [
        owner.actor.userId,
        peer.actor.userId,
      ]);
      await db.spaceMember.update({
        where: { spaceId_userId: { spaceId: owner.actor.spaceId, userId: owner.actor.userId } },
        data: {
          organizationModelConnectionId: null,
          organizationModelProvider: null,
          organizationModelId: null,
        },
      });
      await db.userModelRoleChoice.deleteMany({ where: { userId: owner.actor.userId } });
      await db.spaceModelRoleChoice.deleteMany({ where: { userId: owner.actor.userId } });
      await db.bot.update({
        where: { id: agentIds[1] },
        data: { modelProvider: "openai-compatible", modelId: "invented-model" },
      });
      // The person has no main model. The named bot can still answer on its own grant.
      expect(await rpc(owner.cookie, "me")).toMatchObject({ needsModel: true, defaultModel: null });
      const mixed = {
        groupId,
        text: "@Ada @Bea guarda",
        clientNonce: randomUUID(),
        mentions: [
          { kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] },
          { kind: "bot", id: agentIds[1] },
        ],
      };
      const mixedReceipt = await rpc<{ runIds: string[] }>(owner.cookie, "threads/send", mixed);
      expect(
        await db.run.findMany({
          where: { id: { in: mixedReceipt.runIds } },
          select: { botId: true },
        }),
      ).toEqual([{ botId: agentIds[1] }]);
      // An invalid person mention no longer masks Ada the agent, who has no model.
      await expect(
        rpc(owner.cookie, "threads/send", {
          ...mixed,
          clientNonce: randomUUID(),
          mentions: [
            { kind: "user", id: outsider.actor.userId, ranges: [{ start: 0, end: 4 }] },
            { kind: "bot", id: agentIds[1] },
          ],
        }),
      ).rejects.toThrow("Connect a model");
    } finally {
      handles = original;
      await noModel.stop();
    }
  });
  it("excludes archived, implicitly archived and cleared chats from the space index", async () => {
    const db = asSystem(handles.prisma);
    const called = await rpc<{ id: string }>(owner.cookie, "groups/create", {
      name: "Archived fixture",
      botIds: agentIds,
    });
    const send = () =>
      rpc(owner.cookie, "threads/send", {
        groupId: called.id,
        text: "@Ada guarda",
        clientNonce: randomUUID(),
        mentions: [{ kind: "user", id: peer.actor.userId, ranges: [{ start: 0, end: 4 }] }],
      });
    const indexed = async () =>
      (await rpc<Array<{ groupId: string | null }>>(owner.cookie, "personCalls/unread")).some(
        (row) => row.groupId === called.id,
      );
    await send();
    expect(await indexed()).toBe(true);
    await db.chatGroup.update({ where: { id: called.id }, data: { archivedAt: new Date() } });
    expect(await indexed()).toBe(false);
    await db.chatGroup.update({ where: { id: called.id }, data: { archivedAt: null } });
    await db.bot.update({ where: { id: agentIds[0] }, data: { archivedAt: new Date() } });
    expect(await indexed()).toBe(false);
    await db.bot.update({ where: { id: agentIds[0] }, data: { archivedAt: null } });
    expect(await indexed()).toBe(true);
    await rpc(owner.cookie, "threads/clear", { groupId: called.id });
    expect(await indexed()).toBe(false);
  });
  it("removes calls when a member leaves and denies the departed member any saved calls", async () => {
    const db = asSystem(handles.prisma);
    await db.spaceMember.delete({
      where: { spaceId_userId: { spaceId: owner.actor.spaceId, userId: peer.actor.userId } },
    });
    const thread = await db.thread.findUniqueOrThrow({ where: { groupId } });
    const messages = await db.message.findMany({
      where: { threadId: thread.id },
      select: { id: true },
    });
    expect(
      await db.$queryRaw`SELECT * FROM koala_person_calls WHERE "userId" = ${peer.actor.userId} AND "spaceId" = ${owner.actor.spaceId}`,
    ).toEqual([]);
    const { listPersonCalls } = await import("@rakazo/db");
    // Altro spazio (21/11/2026): a chat of a space the person left is «not found».
    await expect(
      runAsTenant({ userId: peer.actor.userId, spaceId: owner.actor.spaceId }, () =>
        listPersonCalls(
          handles.prisma,
          { ...peer.actor, spaceId: owner.actor.spaceId },
          thread.id,
          messages.map((message) => message.id),
        ),
      ),
    ).rejects.toThrow(/not found/i);
    await expect(
      rpc(
        peer.cookie,
        "personCalls/list",
        { threadId: thread.id, messageIds: messages.map((message) => message.id) },
        owner.actor.spaceId,
      ),
    ).rejects.toThrow();
  });
  it("requires upstream thread_reads.unread for the person-call read trigger", async () => {
    const db = asSystem(handles.prisma);
    const columns = await db.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'thread_reads' AND column_name = 'unread'`;
    expect(columns).toEqual([{ column_name: "unread" }]);
    const triggers = await db.$queryRaw<Array<{ definition: string }>>`
      SELECT pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t
      WHERE t.tgrelid = 'thread_reads'::regclass AND t.tgname = 'koala_person_calls_read'`;
    expect(triggers).toHaveLength(1);
    expect(triggers[0]?.definition).toContain("AFTER UPDATE OF unread");
  });
});
