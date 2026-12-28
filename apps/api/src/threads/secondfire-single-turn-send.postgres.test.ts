import { randomUUID } from "node:crypto";
import type { Actor, MessageBlock } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  createDb,
  createPendingSteeringRun,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
  sendUserMessage,
} from "@secondfire/db";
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

  it("never implicitly approves a pending tool approval on typed text and holds fresh pending steering", async () => {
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

    // Pending steering from the same user waits behind a fresh pending approval card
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

  it("direct line answers only 1:1 messaging questions, retires non-messaging questions into a fresh messaging run, blocks other users, and protects approvals/secrets", async () => {
    // 1. Direct line (messaging trigger) on a 1:1 messaging question answers and resumes that run.
    const directSource = await createThreadMessage(system, {
      threadId,
      role: "user",
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "Invia preventivo via WhatsApp" }],
    });
    const openDirect = await waitingAsk(question, "messaging");
    await system.run.update({
      where: { id: openDirect.run.id },
      data: { sourceMessageId: directSource.id },
    });
    const directResult = await sendUserMessage(system, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      userId: actor.userId,
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "Sì, procedi" }],
      prompt: "Sì, procedi",
      trigger: "messaging",
      clientNonce: `direct-${randomUUID()}`,
    });
    expect(directResult.runId).toBe(openDirect.run.id);
    expect(directResult.taskId).toBe(openDirect.task.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: openDirect.run.id } })).toMatchObject({
      status: "queued",
    });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: openDirect.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "answered" })],
    });
    expect(await system.run.count({ where: { threadId } })).toBe(1);
    await system.run.update({ where: { id: openDirect.run.id }, data: { status: "completed" } });

    // 1b. PROBE7: Direct line message when an app (`user`) or `bot_message` question is open MUST
    // retire the old card without resuming that non-direct-line run, and start a fresh `messaging`
    // run that replies on the direct line and sees the closed question in history.
    for (const nonDirectTrigger of ["user", "bot_message"] as const) {
      const appOpen = await waitingAsk(
        {
          kind: "ask",
          text: "Registro la fattura 123?",
          status: "pending",
          actions: [
            { id: "choice-1", label: "Sì" },
            { id: "choice-2", label: "No" },
          ],
        },
        nonDirectTrigger,
      );
      const waResult = await sendUserMessage(system, {
        spaceId: actor.spaceId,
        threadId,
        botId,
        userId: actor.userId,
        authorUserId: actor.userId,
        blocks: [{ kind: "text", text: "Che tempo fa domani a Milano?" }],
        prompt: "Che tempo fa domani a Milano?",
        trigger: "messaging",
        clientNonce: `probe7-${nonDirectTrigger}-${randomUUID()}`,
      });
      expect(waResult.runId).not.toBe(appOpen.run.id);
      expect(waResult.taskId).toEqual(expect.any(String));
      expect(await system.run.findUniqueOrThrow({ where: { id: appOpen.run.id } })).toMatchObject({
        status: "cancelled",
      });
      expect(
        await system.message.findUniqueOrThrow({ where: { id: appOpen.message.id } }),
      ).toMatchObject({
        blocks: [expect.objectContaining({ kind: "ask", status: "answered" })],
      });
      expect(await system.run.findUniqueOrThrow({ where: { id: waResult.runId! } })).toMatchObject({
        trigger: "messaging",
        status: "queued",
      });
      await system.run.update({ where: { id: waResult.runId! }, data: { status: "completed" } });
    }

    // 2. Live voice (user trigger + live call nonce) from the same person answers the open
    // question, returns taskId+runId so live-voice-bridge wakes it, and creates no duplicate message.
    const openVoice = await waitingAsk(question, "bot_message");
    const messagesBeforeVoice = await system.message.count({ where: { threadId } });
    const voiceResult = await sendUserMessage(system, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      userId: actor.userId,
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "Sì" }],
      prompt: "Sì",
      trigger: "user",
      clientNonce: callClientNonce("call-voice-1", { live: true }),
    });
    expect(voiceResult.runId).toBe(openVoice.run.id);
    expect(voiceResult.taskId).toBe(openVoice.task.id);
    expect(await system.message.count({ where: { threadId } })).toBe(messagesBeforeVoice + 1);
    await system.run.update({ where: { id: openVoice.run.id }, data: { status: "completed" } });

    // 3. When conversation moved past the open question, direct line retires the old card and
    // cancels the stale waiting_input run instead of leaving two open runs.
    const stale = await waitingAsk(question, "bot_message");
    await createThreadMessage(system, {
      threadId,
      botId,
      role: "bot",
      blocks: [{ kind: "text", text: "Altro messaggio successivo" }],
    });
    const afterStale = await sendUserMessage(system, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      userId: actor.userId,
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "Nuova richiesta da WhatsApp" }],
      prompt: "Nuova richiesta da WhatsApp",
      trigger: "messaging",
      clientNonce: `stale-${randomUUID()}`,
    });
    expect(afterStale.runId).not.toBe(stale.run.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: stale.run.id } })).toMatchObject({
      status: "cancelled",
    });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: stale.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "answered" })],
    });
    await system.run.update({ where: { id: afterStale.runId! }, data: { status: "completed" } });

    // 4. Another person MUST NOT answer or retire the owner's open question.
    const otherUser = await system.user.create({
      data: { id: randomUUID(), email: `other-${randomUUID()}@secondfire.test`, name: "Other" },
    });
    const ownersQuestion = await waitingAsk(question, "bot_message");
    const otherResult = await sendUserMessage(system, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      userId: otherUser.id,
      authorUserId: otherUser.id,
      blocks: [{ kind: "text", text: "Risposta di un'altra persona" }],
      prompt: "Risposta di un'altra persona",
      trigger: "messaging",
      clientNonce: `other-${randomUUID()}`,
    });
    expect(otherResult.runId).not.toBe(ownersQuestion.run.id);
    expect(
      await system.run.findUniqueOrThrow({ where: { id: ownersQuestion.run.id } }),
    ).toMatchObject({ status: "waiting_input" });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: ownersQuestion.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "pending" })],
    });
    await system.run.update({ where: { id: otherResult.runId! }, data: { status: "completed" } });
    await system.run.update({
      where: { id: ownersQuestion.run.id },
      data: { status: "completed" },
    });

    // 5. Direct line MUST NEVER approve or retire a pending tool approval or secret request.
    const effectId = randomUUID();
    const approval = await waitingAsk({
      kind: "ask",
      text: "Send email?",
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
        runId: approval.run.id,
        kind: "send_message",
        status: "intended",
        idempotencyKey: `approval:${effectId}`,
        request: { to: "demo@example.test" },
      },
    });
    const approvalReply = await sendUserMessage(system, {
      spaceId: actor.spaceId,
      threadId,
      botId,
      userId: actor.userId,
      authorUserId: actor.userId,
      blocks: [{ kind: "text", text: "allow" }],
      prompt: "allow",
      trigger: "messaging",
      clientNonce: `approval-${randomUUID()}`,
    });
    expect(approvalReply.runId).not.toBe(approval.run.id);
    expect(await system.run.findUniqueOrThrow({ where: { id: approval.run.id } })).toMatchObject({
      status: "waiting_input",
    });
    expect(
      await system.externalEffect.findUniqueOrThrow({ where: { id: effectId } }),
    ).toMatchObject({ status: "intended" });
    expect(
      await system.message.findUniqueOrThrow({ where: { id: approval.message.id } }),
    ).toMatchObject({
      blocks: [expect.objectContaining({ kind: "ask", status: "pending" })],
    });
    await system.user.delete({ where: { id: otherUser.id } });
  });
});
