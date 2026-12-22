import { randomUUID } from "node:crypto";
import type { Actor, MessageBlock } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createPendingSteeringRun,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sendThreadMessage } from "./thread-dispatch.js";
import type { ThreadTarget } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("single-turn private chat user sends (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let actor: Actor;
  let botId: string;
  let threadId: string;
  let peerBotId: string;
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const notify = vi.fn().mockResolvedValue(undefined);

  const question: MessageBlock = {
    kind: "ask",
    text: "Confermi l'operazione?",
    status: "pending",
    actions: [
      { id: "choice-1", label: "Sì" },
      { id: "choice-2", label: "No" },
    ],
  };

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    const identity = await runAsSystem("single-turn send fixture", () =>
      provisionMessagingIdentity(prisma, {
        provider: "test",
        address: `single-turn-send-${randomUUID()}`,
      }),
    );
    ({ botId, threadId } = identity);
    actor = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
    const peer = await system.bot.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        name: "Peer",
        color: "primary",
        thread: { create: { spaceId: actor.spaceId, userId: actor.userId } },
      },
    });
    peerBotId = peer.id;
  });

  afterEach(async () => {
    if (!actor) return;
    await system.messagingIdentity.deleteMany({ where: { userId: actor.userId } });
    await system.organization.deleteMany({ where: { id: actor.spaceId } });
    await system.user.deleteMany({ where: { id: actor.userId } });
  });

  afterAll(async () => {
    await close?.();
  });

  const privateTarget = () =>
    ({ kind: "bot", botId, threadId, bot: { computer: null } }) as ThreadTarget;

  async function waitingAsk(card: MessageBlock = question, trigger = "bot_message") {
    const task = await system.task.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        threadId,
        prompt: "Task in progress",
        status: "waiting_input",
      },
    });
    const run = await system.run.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        threadId,
        taskId: task.id,
        status: "waiting_input",
        trigger,
        startedAt: new Date(Date.now() - 5_000),
      },
    });
    await system.attempt.create({
      data: { runId: run.id, fence: 1, status: "waiting_input", finishedAt: new Date() },
    });
    const message = await createThreadMessage(system, {
      threadId,
      botId,
      runId: run.id,
      role: "bot",
      blocks: [card],
    });
    return { run, task, message };
  }

  it("routes a normal user message to the open question even after a queued bot_message arrived", async () => {
    const open = await waitingAsk(question, "bot_message");
    // Another bot sends a message while the question is open: queued run + bot_message_received.
    const peerTask = await system.task.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        threadId,
        prompt: "Update from peer",
        status: "queued",
      },
    });
    const peerRun = await system.run.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        threadId,
        taskId: peerTask.id,
        status: "queued",
        trigger: "bot_message",
      },
    });
    await createThreadMessage(system, {
      threadId,
      role: "user",
      runId: peerRun.id,
      blocks: [
        {
          kind: "bot_message_received",
          fromBotId: peerBotId,
          fromBotName: "Peer",
          text: "Ho finito la verifica",
          hop: 1,
          intent: "status",
        },
      ],
    });

    const result = await runAsTenant(actor, () =>
      sendThreadMessage(
        { prisma, sandbox: {} as never, events: { notify } as never, jobs: { enqueue } as never },
        actor,
        privateTarget(),
        { text: "Procedi pure con la prima opzione", clientNonce: randomUUID() },
      ),
    );

    // Must answer and resume the SAME open run instead of cancelling it and creating a third run.
    expect(result.runId).toBe(open.run.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: open.run.id } })).toMatchObject({
      status: "queued",
    });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: open.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "answered" })],
    });
    expect(await system.run.count({ where: { threadId } })).toBe(2);
  });

  it("closes an open question and resumes the same run when the person sends an attachment without text", async () => {
    const open = await waitingAsk({
      kind: "ask",
      text: "Allega la fattura PDF",
      status: "pending",
    });
    const artifact = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        name: "fattura.pdf",
        mimeType: "application/pdf",
        size: 100,
        hash: "fixture-pdf",
        storageKey: "fixture-pdf",
      },
    });

    const result = await runAsTenant(actor, () =>
      sendThreadMessage(
        { prisma, sandbox: {} as never, events: { notify } as never, jobs: { enqueue } as never },
        actor,
        privateTarget(),
        { artifactIds: [artifact.id], clientNonce: randomUUID() },
      ),
    );

    expect(result.runId).toBe(open.run.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: open.run.id } })).toMatchObject({
      status: "queued",
    });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: open.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "answered" })],
    });
    expect(await system.run.count({ where: { threadId } })).toBe(1);
  });

  it("never implicitly approves a pending tool approval on typed text and serializes the resumed approval against the new user run", async () => {
    const effectId = randomUUID();
    const open = await waitingAsk({
      kind: "ask",
      text: "Confirm sending email?",
      approvalEffectId: effectId,
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    });
    await system.externalEffect.create({
      data: {
        id: effectId,
        spaceId: actor.spaceId,
        runId: open.run.id,
        kind: "send_message",
        status: "intended",
        idempotencyKey: `approval:${effectId}`,
        request: { to: "demo@example.test" },
      },
    });

    const result = await runAsTenant(actor, () =>
      sendThreadMessage(
        { prisma, sandbox: {} as never, events: { notify } as never, jobs: { enqueue } as never },
        actor,
        privateTarget(),
        { text: "allow", clientNonce: randomUUID() },
      ),
    );

    // Typed text MUST NOT approve or retire the approval card.
    expect(result.runId).not.toBe(open.run.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: open.run.id } })).toMatchObject({
      status: "waiting_input",
    });
    expect(
      await system.externalEffect.findUniqueOrThrow({ where: { id: effectId } }),
    ).toMatchObject({ status: "intended" });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: open.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "pending" })],
    });

    // Pending steering from the same user also waits behind the pending approval card
    // instead of spawning a parallel follow_up run.
    await system.run.update({ where: { id: result.runId! }, data: { status: "completed" } });
    const pendingMsg = await createThreadMessage(system, {
      threadId,
      role: "user",
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "Queued message" }],
    });
    await system.steeringMessage.create({
      data: { messageId: pendingMsg.id, botId, userId: actor.userId, runId: null },
    });
    expect(
      await system.$transaction((tx) =>
        createPendingSteeringRun(tx, { spaceId: actor.spaceId, threadId, botId }),
      ),
    ).toBeNull();
  });
});
