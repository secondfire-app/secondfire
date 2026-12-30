import { randomUUID } from "node:crypto";
import { createRouterClient } from "@orpc/server";
import type { MeetingCalendarOptions } from "@secondfire/adapters";
import { MeetingCalendarService } from "@secondfire/adapters";
import type { Actor, HomeMailRequest } from "@secondfire/contracts";
import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import { readHomeRequests } from "@secondfire/core/secondfire-home";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createRepos,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { listDashboardCards } from "./dashboard.js";
import { listSpaceRuns } from "./runs.js";
import { readHomeMail } from "./secondfire-home-mail.js";

const url = process.env.DATABASE_URL;
describe.skipIf(!url || process.env.VERIFY_DATABASE !== "1")("Home requests (PostgreSQL)", () => {
  let reads = 0;
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let system: PrismaClient;
  beforeAll(() => {
    db = createDb(url!, { onQuerySuccess: () => reads++ });
    prisma = db.prisma;
    system = asSystem(prisma);
  });
  let identity: Awaited<ReturnType<typeof provisionMessagingIdentity>>;
  let owner: Actor;
  let member: Actor;
  beforeEach(async () => {
    identity = await runAsSystem("Home fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `home-${randomUUID()}` }),
    );
    owner = { ...identity, email: "owner@example.test", isDeploymentOwner: false };
    const id = randomUUID();
    member = { ...owner, userId: id, email: `${id}@example.test` };
    const { spaceId } = owner;
    await system.user.create({
      data: { id, email: member.email, name: "Team member", emailVerified: true },
    });
    await system.member.create({
      data: { id, organizationId: spaceId, userId: id, role: "member", createdAt: new Date() },
    });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await system.messagingIdentity.deleteMany({ where: { userId: owner.userId } });
    await system.organization.deleteMany({ where: { id: owner.spaceId } });
    await system.user.deleteMany({ where: { id: { in: [owner.userId, member.userId] } } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await db.pool.end();
  });
  const read = (actor: Actor) =>
    runAsTenant(actor, () =>
      listDashboardCards(prisma, actor, { status: "pending", limit: 50, home: {} }),
    );

  const makeBot = (name: string) =>
    runAsTenant(owner, () =>
      createRepos(prisma).createBot(owner, {
        name,
        description: "",
        instructions: "",
        notifyOnFinish: false,
      }),
    );
  const stop = async (botId: string, threadId: string, userId: string) => {
    await system.run.create({
      data: {
        threadId,
        botId,
        spaceId: owner.spaceId,
        userId,
        prompt: "Pause",
        status: "waiting_takeover",
        trigger: "user",
      },
    });
    return { botId, threadId, groupId: null };
  };

  it("reports only the current person's calendar link on request, without fetching events", async () => {
    const { spaceId, userId, botId } = identity;
    const provider = "test-calendar";
    const meetingCalendar = new MeetingCalendarService({
      prisma,
      provider: { id: provider },
      enabled: () => true,
    } as unknown as MeetingCalendarOptions);
    const router = createRouter({ prisma, meetingCalendar, env: {} } as unknown as RouterDeps);
    const read = (input: { botId: string; includeConnection?: true }) =>
      runAsTenant(owner, () =>
        createRouterClient(router, { context: { actor: owner } }).meetingCalendar.status(input),
      );
    const link = { id: randomUUID(), spaceId, userId, provider, externalCalendarId: randomUUID() };
    const input = { botId, includeConnection: true } as const;
    try {
      await system.meetingCalendarConnection.create({
        data: {
          ...link,
          id: randomUUID(),
          userId: member.userId,
          externalCalendarId: randomUUID(),
        },
      });
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      await expect(read(input)).resolves.toEqual({ available: true, connected: false });
      await system.meetingCalendarConnection.create({ data: link });
      await expect(read({ botId })).resolves.toEqual({ available: true });
      await expect(read(input)).resolves.toEqual({ available: true, connected: true });
      await expect(read({ ...input, botId: randomUUID() })).rejects.toThrow();
      vi.stubEnv("SECONDFIRE_PILOT", "0");
      await expect(read(input)).resolves.toEqual({ available: true });
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      await system.meetingCalendarConnection.update({
        where: { id: link.id },
        data: { disconnecting: true },
      });
      await expect(read(input)).resolves.toEqual({ available: true, connected: false });
    } finally {
      vi.unstubAllEnvs();
      await system.meetingCalendarConnection.deleteMany({ where: { spaceId } });
    }
  });

  it("bases Home suggestions on available connections and bot assignments, never on a name", async () => {
    const { userId, spaceId, botId } = identity;
    const source = {
      userId,
      spaceId,
      connectorId: "test",
      displayName: "Gmail",
      status: "connected",
    };
    const empty = { mail: false, calendar: false, invoices: false };
    const router = createRouter({
      prisma,
      env: {},
      connectors: { managed: (id: string) => (id === "test" ? {} : undefined) },
      mcpOAuth: { summaryFor: async () => ({ status: "connected" }) },
    } as unknown as RouterDeps);
    const read = (id = botId) =>
      runAsTenant(owner, () =>
        createRouterClient(router, { context: { actor: owner } }).dashboard.homeSources({
          botId: id,
        }),
      );
    try {
      vi.stubEnv("SECONDFIRE_PILOT", "1");
      await system.connection.createMany({
        data: [
          { ...source, provider: "other" },
          { ...source, userId: member.userId, provider: "gmail" },
          { ...source, provider: "googlecalendar", status: "revoked" },
          { ...source, provider: "quickbooks", connectorId: "missing" },
        ],
      });
      await expect(read()).resolves.toEqual(empty);
      await system.connection.create({ data: { ...source, provider: "googlecalendar" } });
      await expect(read()).resolves.toEqual({ ...empty, calendar: true });
      const mail = await system.mcpServer.create({
        data: {
          userId,
          spaceId,
          slug: "inbox",
          name: "Post",
          transport: "http",
          endpoint: "https://gmailmcp.googleapis.com/mcp/v1",
          allBots: false,
        },
      });
      await expect(read()).resolves.toEqual({ ...empty, calendar: true });
      const assigned = await system.botMcpServer.create({
        data: { spaceId, userId, serverId: mail.id, botId, allowAllTools: true },
      });
      await expect(read()).resolves.toEqual({ ...empty, calendar: true, mail: true });
      await system.botMcpServer.update({
        where: { id: assigned.id },
        data: { allowAllTools: false, allowedTools: ["send_message"] },
      });
      await expect(read()).resolves.toEqual({ ...empty, calendar: true });
      await system.connection.updateMany({ where: { spaceId }, data: { status: "revoked" } });
      await expect(read()).resolves.toEqual(empty);
      await expect(read(randomUUID())).rejects.toThrow();
      vi.stubEnv("SECONDFIRE_PILOT", "0");
      await expect(read()).rejects.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reports real times and active computer leases only on the visible jobs Home asked for", async () => {
    const { threadId, botId, spaceId, userId } = identity;
    const startedAt = new Date(Date.UTC(2026, 0, 12, 14));
    const run = await system.run.create({
      data: {
        threadId,
        botId,
        spaceId,
        userId,
        prompt: "Check quotes",
        status: "running",
        trigger: "user",
        startedAt,
      },
    });
    const key = randomUUID();
    const machine = await system.computer.create({
      data: { spaceId, userId, scopeKey: key, homeKey: key, kind: "fake", state: "running" },
    });
    const lease = await system.computerExecutionLease.create({
      data: {
        botId,
        computerId: machine.id,
        runId: run.id,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const list = (home?: true) =>
      runAsTenant(owner, () => listSpaceRuns(prisma, owner, "active", undefined, undefined, home));
    expect((await list())[0]).not.toHaveProperty("home");
    expect((await list(true))[0]?.home).toEqual({
      startedAt: startedAt.toISOString(),
      computer: true,
    });
    await system.computerExecutionLease.update({
      where: { id: lease.id },
      data: { expiresAt: new Date(0) },
    });
    expect((await list(true))[0]?.home?.computer).toBe(false);
    await system.run.update({ where: { id: run.id }, data: { status: "queued" } });
    expect((await list(true))[0]?.home?.startedAt).toBeUndefined();
    await system.bot.update({ where: { id: botId }, data: { conversationMode: "private" } });
    expect(await list(true)).toEqual([]);
  });

  it("shows a proposed attachment only to the person still able to approve this exact send", async () => {
    const { threadId, botId, spaceId, userId } = identity;
    const run = await system.run.create({
      data: {
        threadId,
        botId,
        spaceId,
        userId,
        prompt: "Prepare",
        status: "waiting_input",
        trigger: "user",
      },
    });
    const connection = await system.mcpServer.create({
      data: {
        userId,
        spaceId,
        name: "Mail",
        slug: "mail",
        transport: "http",
        allBots: true,
        endpoint: "https://gmailmcp.googleapis.com/mcp/v1",
      },
    });
    const route = {
      connectorId: "mcp",
      resourceId: connection.id,
      resourceRevision: connection.revision,
      toolName: "send_message",
      gmailConfirmation: true,
    };
    const data =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const args = {
      to: ["a@example.test"],
      subject: "Review",
      body: "Please read",
      attachments: [{ filename: "note.png", data }],
    };
    const effect = await system.externalEffect.create({
      data: {
        spaceId,
        runId: run.id,
        kind: "mcp__mail__send_message",
        status: "intended",
        idempotencyKey: randomUUID(),
        request: [CATALOG_APPROVAL_TOOL, "direct", { route, args }],
      },
    });
    const block = {
      kind: "ask",
      text: "Send?",
      status: "pending",
      approvalEffectId: effect.id,
      detailFormat: "text",
      detail: "To: a@example.test\nSubject: Review\nAttachments: note.png\n\nMessage\nPlease read",
    } as const;
    const message = await createThreadMessage(system, {
      threadId,
      botId,
      role: "bot",
      runId: run.id,
      blocks: [block],
    });
    const input = {
      messageId: message.id,
      blockIndex: 0,
      botId,
      threadId,
      runId: run.id,
      approvalEffectId: effect.id,
    };
    const open = (actor: Actor, changes: Partial<HomeMailRequest> = {}) =>
      runAsTenant(actor, () => readHomeMail(prisma, actor, { ...input, preview: 0, ...changes }));
    expect((await read(owner)).items[0]).toMatchObject({ canAnswer: true, messageId: message.id });
    const original = await open(owner);
    for (const key of ["account", "deadline", "review"]) expect(original).not.toHaveProperty(key);
    expect(original?.attachments).toEqual([
      {
        name: "note.png",
        mimeType: "image/png",
        previewable: true,
        preview: { type: "image/png", base64: data },
      },
    ]);
    expect((await open(owner, { preview: undefined }))?.attachments).toEqual([
      { name: "note.png", mimeType: "image/png", previewable: true },
    ]);
    expect(await open(member)).toBeNull();
    for (const change of [
      { blockIndex: 1 },
      { botId: randomUUID() },
      { threadId: randomUUID() },
      { runId: randomUUID() },
      { approvalEffectId: randomUUID() },
    ]) {
      expect(await open(owner, change)).toBeNull();
    }
    const where = { id: connection.id };
    await system.mcpServer.update({ where, data: { allBots: false } });
    expect(await open(owner)).toBeNull();
    await system.mcpServer.update({ where, data: { allBots: true, revision: 2 } });
    expect(await open(owner)).toBeNull();
    await system.mcpServer.update({ where, data: { revision: 1 } });
    const update = (patch: Record<string, string | boolean>) =>
      system.message.update({
        where: { id: message.id },
        data: { blocks: [{ ...block, ...patch }] },
      });
    await update({ detail: "Different send" });
    expect(await open(owner)).toBeNull();
    await update({ dismissed: true });
    expect(await open(owner)).toBeNull();
    await update({});
    await system.bot.update({ where: { id: botId }, data: { archivedAt: new Date() } });
    expect(await open(owner)).toBeNull();
    await system.bot.update({ where: { id: botId }, data: { archivedAt: null } });
    expect(await open(owner)).not.toBeNull();

    // A mail without files was never part of the ordinary Home read.
    const { attachments: _files, ...plain } = args;
    const letter = {
      ...block,
      detail: "To: a@example.test\nSubject: Review\n\nMessage\nPlease read",
      actions: [
        { id: "allow", label: "Once" },
        { id: "deny", label: "No" },
      ],
    };
    await system.externalEffect.update({
      where: { id: effect.id },
      data: { request: [CATALOG_APPROVAL_TOOL, "direct", { route, args: plain }] },
    });
    await system.message.update({ where: { id: message.id }, data: { blocks: [letter] } });
    const expanded = (preview?: number) =>
      runAsTenant(owner, () => readHomeMail(prisma, owner, { ...input, preview }, "session"));
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    expect(await expanded(0)).toBeNull();
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    expect(await open(owner)).toBeNull();
    expect(await expanded()).toBeNull();
    expect(await expanded(0)).toMatchObject({
      to: "a@example.test",
      account: "Mail",
      attachments: [],
      review: { version: expect.any(String) },
    });
    await system.externalEffect.update({ where: { id: effect.id }, data: { status: "approved" } });
    expect(await expanded(0)).toBeNull();
  });

  it("only sends the real deadline to Home for a pending approval from this run", async () => {
    const { threadId, botId, spaceId, userId } = identity;
    const run = await system.run.create({
      data: {
        threadId,
        botId,
        spaceId,
        userId,
        prompt: "Post the update",
        status: "waiting_input",
        trigger: "routine",
      },
    });
    const deadline = new Date(Date.now() + 2 * 3600000);
    const issue = (runId: string) =>
      system.externalEffect.create({
        data: {
          spaceId,
          runId,
          kind: "post_update",
          status: "intended",
          idempotencyKey: randomUUID(),
          request: {},
          approvalDeadline: deadline,
        },
      });
    const effect = await issue(run.id);
    const other = await system.run.create({
      data: {
        threadId,
        botId,
        spaceId,
        userId: member.userId,
        prompt: "Approve an update",
        status: "waiting_input",
        trigger: "user",
      },
    });
    const unrelated = await issue(other.id);
    const question = (approvalEffectId: string) =>
      ({ kind: "ask", status: "pending", text: "Publish?", approvalEffectId }) as const;
    await createThreadMessage(system, {
      threadId,
      botId,
      role: "bot",
      runId: run.id,
      blocks: [question(effect.id), question(unrelated.id)],
    });
    vi.stubEnv("SECONDFIRE_PILOT", "0");
    reads = 0;
    const disabled = await read(owner);
    const usual = reads;
    expect(disabled.items).toHaveLength(2);
    expect(disabled.items[0]).not.toHaveProperty("approvalDeadline");
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    reads = 0;
    const page = await read(owner);
    expect(reads).toBe(usual + 1);
    expect(page.items.find((item) => item.blockIndex === 0)).toMatchObject({
      approvalDeadline: deadline.toISOString(),
    });
    expect(page.items.find((item) => item.blockIndex === 1)).not.toHaveProperty("approvalDeadline");
    const plain = await runAsTenant(owner, () =>
      listDashboardCards(prisma, owner, { status: "pending", limit: 50 }),
    );
    expect(plain.items).toHaveLength(2);
    expect(plain.items[0]).not.toHaveProperty("approvalDeadline");
    expect((await read(member)).items).toHaveLength(0);
  });

  it("finds my request behind fifty for a colleague, on Home and in the ordinary queue", async () => {
    const { threadId, botId, spaceId } = identity;
    const run = async (userId: string) =>
      system.run.create({
        data: {
          threadId,
          botId,
          spaceId,
          userId,
          prompt: "Choose",
          status: "waiting_input",
          trigger: "user",
        },
      });
    const mine = await run(member.userId);
    const theirs = await run(owner.userId);
    const first = await createThreadMessage(system, {
      threadId,
      botId,
      role: "bot",
      runId: mine.id,
      blocks: [{ kind: "ask", text: "Member review", status: "pending" }],
    });
    await system.message.createMany({
      data: Array.from({ length: 50 }, (_, index) => ({
        threadId,
        botId,
        seq: first.seq + index + 1,
        role: "bot",
        runId: theirs.id,
        blocks: [{ kind: "ask", text: "Owner review", status: "pending" }],
      })),
    });
    const ordinary = await runAsTenant(member, () =>
      listDashboardCards(prisma, member, { status: "pending", limit: 50 }),
    );
    expect(ordinary.pendingCount).toBe(1);
    expect(ordinary.items).toMatchObject([{ messageId: first.id, canAnswer: true }]);
    const result = await read(member);
    expect(result.items.map((item) => item.messageId)).toEqual([first.id]);
    expect(result.pendingCount).toBe(1);
    expect(result.home).toEqual({ takeovers: [] });
  });

  it("finds my cards beyond the usual 500-message scan even when a page ends mid-tie", async () => {
    const { threadId, botId, spaceId } = identity;
    const second = await makeBot("Calendar");
    const third = await makeBot("Orders");
    const createdAt = new Date("2027-01-12T10:00:00Z");
    for (const thread of [
      { threadId, botId },
      { threadId: second.threadId!, botId: second.id },
      { threadId: third.threadId!, botId: third.id },
    ]) {
      const run = await system.run.create({
        data: {
          ...thread,
          spaceId,
          userId: owner.userId,
          prompt: "Choose",
          status: "waiting_input",
          trigger: "user",
        },
      });
      await system.message.createMany({
        data: Array.from({ length: 170 }, (_, index) => ({
          ...thread,
          seq: 100 + index,
          role: "bot",
          createdAt,
          runId: run.id,
          // Three chats share each sequence. The viewer’s cards span rows 100–102 and 508–510.
          blocks:
            index === 136 || index === 0
              ? [{ kind: "choice", question: "Choose a day", options: [] }]
              : [{ kind: "ask", text: "Owner review", status: "pending" }],
        })),
      });
    }
    const result = await readHomeRequests((before) =>
      runAsTenant(member, () =>
        listDashboardCards(prisma, member, { status: "pending", limit: 50, home: { before } }),
      ),
    );
    expect(result.pendingCount).toBe(6);
    expect(new Set(result.items.map((item) => item.messageId)).size).toBe(6);
    expect(new Set(result.items.map((item) => item.threadId))).toEqual(
      new Set([threadId, second.threadId, third.threadId]),
    );
  });

  it("reads only my visible computer requests in a fixed number of queries and honors revocation", async () => {
    const add = async (userId: string, name: string) => {
      const bot = await makeBot(name);
      return stop(bot.id, bot.threadId!, userId);
    };
    const mine = await add(member.userId, "Member");
    const theirs = await add(owner.userId, "Owner");
    reads = 0;
    const first = await read(member);
    const initial = reads;
    expect(first.home?.takeovers).toEqual([mine]);
    const others: string[] = [];
    for (let index = 1; index < 30; index++) {
      const current = await add(member.userId, `Team ${index}`);
      others.push(current.botId);
    }
    reads = 0;
    const all = await read(member);
    expect(all.home?.takeovers).toHaveLength(30);
    expect(reads).toBe(initial);
    await system.bot.update({ where: { id: mine.botId }, data: { access: "selected" } });
    reads = 0;
    const next = await read(member);
    expect(new Set(next.home?.takeovers.map((item) => item.botId))).toEqual(new Set(others));
    expect(reads).toBe(initial);
    expect((await read(owner)).home?.takeovers).toEqual([theirs]);
    await system.bot.updateMany({
      where: { id: { in: others } },
      data: { archivedAt: new Date() },
    });
    expect((await read(member)).home?.takeovers).toEqual([]);
  });

  it("keeps a private bot's requests in the member's current thread", async () => {
    const bot = await makeBot("Private notes");
    const { spaceId } = owner;
    await system.bot.update({ where: { id: bot.id }, data: { conversationMode: "private" } });
    const privateChat = (memberUserId: string) =>
      system.thread.create({
        data: { spaceId, userId: memberUserId, memberUserId, memberBotId: bot.id },
      });
    const mine = await privateChat(member.userId);
    const theirs = await privateChat(owner.userId);
    const expected = await stop(bot.id, mine.id, member.userId);
    await stop(bot.id, theirs.id, member.userId);
    await stop(bot.id, bot.threadId!, member.userId);
    const ask = {
      botId: bot.id,
      role: "bot" as const,
      blocks: [{ kind: "choice" as const, question: "Which day?", options: [] }],
    };
    for (const threadId of [mine.id, theirs.id, bot.threadId!]) {
      await createThreadMessage(system, { ...ask, threadId });
    }
    const result = await read(member);
    expect(result.home?.takeovers).toEqual([expected]);
    expect(result.items.map((item) => item.threadId)).toEqual([mine.id]);
    expect((await read(owner)).items.map((item) => item.threadId)).toEqual([theirs.id]);
  });
});
