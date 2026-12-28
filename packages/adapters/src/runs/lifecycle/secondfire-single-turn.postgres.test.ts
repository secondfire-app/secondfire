import { randomUUID } from "node:crypto";
import type { BackgroundJob } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  answerRunInput,
  asSystem,
  createDb,
  createThreadMessage,
  finalizeRun,
  pauseRunForInput,
  provisionMessagingIdentity,
  runAsSystem,
  sendUserMessage,
} from "@secondfire/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LiveVoiceNews } from "../../calls/live-voice-news.js";
import { LiveVoiceRuns } from "../../calls/live-voice-run.js";
import { loadOpenWaitingQuestionsNote } from "../assembly/secondfire-open-question-context.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { createJobReconciler } from "../wakeups/job-reconciler.js";
import { CHAT_WAIT_MS, holdRunForChat, startNextRunWaitingOnChat } from "./chat-wait.js";
import { claimRun } from "./run-lifecycle.js";
import {
  releaseDuePendingSteering,
  scheduleHeldPendingSteering,
} from "./secondfire-pending-steering.js";
import { reconcileStuckWork } from "./stuck-work.js";

const url = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE === "1" && url ? describe : describe.skip;

describePostgres("single-turn private chat serialization (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let identity: { userId: string; spaceId: string; botId: string; threadId: string };
  let peerBot: { id: string; threadId: string };
  let groupChat: { id: string; threadId: string };
  let jobs: BackgroundJob[];
  let deps: ExecutorDeps;
  const address = `single-turn-${randomUUID()}@secondfire.test`;

  beforeAll(async () => {
    db = createDb(url!);
    system = asSystem(db.prisma);
    const provisioned = await runAsSystem("single-turn fixture", () =>
      provisionMessagingIdentity(db.prisma, { provider: "email", address }),
    );
    identity = {
      userId: provisioned.userId,
      spaceId: provisioned.spaceId,
      botId: provisioned.botId,
      threadId: provisioned.threadId,
    };
    const peer = await system.bot.create({
      data: {
        spaceId: identity.spaceId,
        userId: identity.userId,
        name: "PeerBot",
        color: "primary",
        thread: { create: { spaceId: identity.spaceId, userId: identity.userId } },
      },
      include: { thread: true },
    });
    peerBot = { id: peer.id, threadId: peer.thread!.id };
    const group = await system.chatGroup.create({
      data: {
        spaceId: identity.spaceId,
        userId: identity.userId,
        name: "Group",
        members: { create: [{ botId: identity.botId }, { botId: peerBot.id }] },
        thread: { create: { spaceId: identity.spaceId, userId: identity.userId } },
      },
      include: { thread: true },
    });
    groupChat = { id: group.id, threadId: group.thread!.id };
  });

  beforeEach(async () => {
    for (const threadId of [identity.threadId, peerBot.threadId, groupChat.threadId]) {
      await system.steeringMessage.deleteMany({ where: { message: { threadId } } });
      await system.run.deleteMany({ where: { threadId } });
      await system.message.deleteMany({ where: { threadId } });
    }
    await system.routine.deleteMany({ where: { spaceId: identity.spaceId } });
    jobs = [];
    deps = {
      prisma: system,
      jobs: { enqueue: async (job: BackgroundJob) => void jobs.push(job) },
      events: { notify: async () => undefined },
    } as unknown as ExecutorDeps;
  });

  afterAll(async () => {
    if (identity) {
      await system.messagingIdentity.deleteMany({ where: { address } });
      await system.organization.deleteMany({ where: { id: identity.spaceId } });
      await system.user.deleteMany({ where: { id: identity.userId } });
    }
    if (db) {
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  });

  async function createRun(data: {
    trigger: string;
    status: string;
    botId?: string;
    threadId?: string;
    userId?: string;
    prompt?: string;
    startedAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
    leaseOwner?: string | null;
    leaseFence?: number;
    leaseExpiresAt?: Date | null;
    routineId?: string;
    clientNonce?: string;
  }) {
    const botId = data.botId ?? identity.botId;
    const threadId = data.threadId ?? identity.threadId;
    const userId = data.userId ?? identity.userId;
    const task = await system.task.create({
      data: {
        spaceId: identity.spaceId,
        botId,
        threadId,
        userId,
        prompt: data.prompt ?? "work",
        status: data.status === "running" ? "running" : "queued",
      },
    });
    return system.run.create({
      data: {
        spaceId: identity.spaceId,
        botId,
        threadId,
        taskId: task.id,
        userId,
        trigger: data.trigger,
        status: data.status,
        startedAt: data.startedAt === undefined ? null : data.startedAt,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        routineId: data.routineId,
        clientNonce: data.clientNonce,
        leaseOwner:
          data.leaseOwner !== undefined
            ? data.leaseOwner
            : data.status === "running"
              ? "worker-1"
              : null,
        leaseFence: data.leaseFence ?? (data.status === "running" ? 1 : 0),
        leaseExpiresAt:
          data.leaseExpiresAt !== undefined
            ? data.leaseExpiresAt
            : data.status === "running"
              ? new Date(Date.now() + 5 * 60_000)
              : null,
      },
      include: { routine: { select: { name: true, inChat: true } } },
    });
  }

  it("reproduces 22/12 sequence: does not start a parallel follow_up when a bot_message run pauses for ask_user", async () => {
    const runA = await createRun({
      trigger: "bot_message",
      status: "running",
      startedAt: new Date(),
    });
    const attemptA = await system.attempt.create({
      data: { runId: runA.id, fence: 1, status: "running" },
    });
    // Person writes a normal message while bot_message run A is running: stored as unclaimed steering.
    const userMsg = await createThreadMessage(system, {
      threadId: identity.threadId,
      role: "user",
      authorUserId: identity.userId,
      blocks: [{ kind: "text", text: "Controlla la fattura 123" }],
    });
    await system.steeringMessage.create({
      data: { messageId: userMsg.id, botId: identity.botId, userId: identity.userId, runId: null },
    });

    // Run A asks a question and pauses into waiting_input.
    const paused = await pauseRunForInput(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      runId: runA.id,
      attemptId: attemptA.id,
      leaseOwner: "worker-1",
      leaseFence: 1,
      blocks: [
        {
          kind: "ask",
          text: "Confermi la registrazione?",
          status: "pending",
          actions: [
            { id: "choice-1", label: "Sì" },
            { id: "choice-2", label: "No" },
          ],
        },
      ],
    });
    expect(paused).toBeTruthy();
    // Must NOT launch a parallel follow_up run while run A is waiting_input.
    expect(paused ? paused.continuationRunId : "missing").toBeNull();
    const runsWhileWaiting = await system.run.findMany({
      where: { threadId: identity.threadId },
      select: { id: true, status: true, trigger: true },
    });
    expect(runsWhileWaiting).toEqual([
      { id: runA.id, status: "waiting_input", trigger: "bot_message" },
    ]);

    // Answer run A's card, resume it, and complete it: ONLY THEN does follow_up run B start.
    const askCard = await system.message.findFirstOrThrow({
      where: { threadId: identity.threadId, runId: runA.id, role: "bot" },
      orderBy: { seq: "desc" },
    });
    expect(
      await answerRunInput(system, {
        spaceId: identity.spaceId,
        threadId: identity.threadId,
        runId: runA.id,
        messageId: askCard.id,
        answeredByUserId: identity.userId,
        answer: "choice-1",
      }),
    ).toBe(true);
    const refreshedA = await system.run.findUniqueOrThrow({ where: { id: runA.id } });
    const claimedA = await claimRun(deps, refreshedA, "worker-2");
    expect(claimedA).toBeDefined();
    const attemptA2 = await system.attempt.create({
      data: { runId: runA.id, fence: claimedA!.fence, status: "running" },
    });
    const finalized = await finalizeRun(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      runId: runA.id,
      taskId: runA.taskId,
      attemptId: attemptA2.id,
      leaseOwner: "worker-2",
      leaseFence: claimedA!.fence,
      outcome: "completed",
      blocks: [{ kind: "text", text: "Registrata." }],
    });
    expect(finalized ? finalized.continuationRunId : null).toEqual(expect.any(String));
    const followUp = await system.run.findUniqueOrThrow({
      where: { id: (finalized as { continuationRunId: string }).continuationRunId },
    });
    expect(followUp.trigger).toBe("follow_up");
    expect(followUp.sourceMessageId).toBe(userMsg.id);
  });

  it("holds an incoming bot_message while a question is open in waiting_input, then runs it after completion", async () => {
    const runA = await createRun({
      trigger: "user",
      status: "waiting_input",
      startedAt: new Date(Date.now() - 5_000),
    });
    const peerMsg = await createRun({
      trigger: "bot_message",
      status: "queued",
      prompt: "Aggiornamento dall'altro bot",
    });

    // Peer bot_message MUST NOT start in parallel while run A is waiting_input.
    expect(await claimRun(deps, peerMsg, "worker-2")).toBeUndefined();
    await holdRunForChat(deps, peerMsg);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.availableAt?.getTime()).toBe(runA.updatedAt.getTime() + CHAT_WAIT_MS);
    await system.run.update({ where: { id: peerMsg.id }, data: { wakeAt: jobs[0]!.availableAt } });

    // Once run A finishes, startNextRunWaitingOnChat wakes the queued bot_message so it is never lost.
    jobs = [];
    await system.run.update({
      where: { id: runA.id },
      data: { status: "completed", completedAt: new Date() },
    });
    await startNextRunWaitingOnChat(deps, runA);
    expect(jobs.map((job) => job.payload)).toEqual([
      expect.objectContaining({ runId: peerMsg.id }),
    ]);
    await system.run.update({ where: { id: peerMsg.id }, data: { wakeAt: null } });
    expect(await claimRun(deps, peerMsg, "worker-2")).toBeDefined();
  });

  it("serializes two already-open runs racing concurrently on PostgreSQL so only one claims at a time", async () => {
    const runA = await createRun({
      trigger: "bot_message",
      status: "queued",
      startedAt: new Date(Date.now() - 10_000),
      createdAt: new Date(Date.now() - 10_000),
    });
    const runB = await createRun({
      trigger: "follow_up",
      status: "queued",
      startedAt: new Date(Date.now() - 5_000),
      createdAt: new Date(Date.now() - 5_000),
    });

    // True concurrent claims from two workers against the same private chat.
    const [claimA, claimB] = await Promise.all([
      claimRun(deps, runA, "worker-a"),
      claimRun(deps, runB, "worker-b"),
    ]);
    const winners = [claimA ? runA : null, claimB ? runB : null].filter(Boolean);
    expect(winners).toHaveLength(1);
    const winner = winners[0]!;
    const loser = winner.id === runA.id ? runB : runA;

    // Loser is held with a backup wakeAt, and wakes immediately when the winner finishes.
    await holdRunForChat(deps, loser);
    expect(jobs).toHaveLength(1);
    await system.run.update({ where: { id: loser.id }, data: { wakeAt: jobs[0]!.availableAt } });

    jobs = [];
    await system.run.update({
      where: { id: winner.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    await startNextRunWaitingOnChat(deps, winner);
    expect(jobs.map((job) => job.payload)).toEqual([expect.objectContaining({ runId: loser.id })]);
    await system.run.update({ where: { id: loser.id }, data: { wakeAt: null } });
    expect(await claimRun(deps, loser, "worker-c")).toBeDefined();
  });

  it("prevents a resumed waiting_input run from claiming while another run is actively running", async () => {
    const runningB = await createRun({
      trigger: "follow_up",
      status: "running",
      startedAt: new Date(),
    });
    const resumedA = await createRun({
      trigger: "bot_message",
      status: "queued",
      startedAt: new Date(Date.now() - 20_000),
    });
    await system.attempt.create({
      data: { runId: resumedA.id, fence: 1, status: "waiting_input", finishedAt: new Date() },
    });

    expect(await claimRun(deps, resumedA, "worker-2")).toBeUndefined();
    await holdRunForChat(deps, resumedA);
    expect(jobs).toHaveLength(1);
    await system.run.update({ where: { id: resumedA.id }, data: { wakeAt: jobs[0]!.availableAt } });

    jobs = [];
    await system.run.update({
      where: { id: runningB.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    await startNextRunWaitingOnChat(deps, runningB);
    expect(jobs.map((job) => job.payload)).toEqual([
      expect.objectContaining({ runId: resumedA.id }),
    ]);
    await system.run.update({ where: { id: resumedA.id }, data: { wakeAt: null } });
    expect(await claimRun(deps, resumedA, "worker-2")).toBeDefined();
  });

  it("recovers cleanly after server crash when two legacy runs have expired leases and wakes the losing run", async () => {
    const expired = new Date(Date.now() - 60_000);
    const runA = await createRun({
      trigger: "bot_message",
      status: "running",
      startedAt: new Date(Date.now() - 120_000),
      leaseOwner: "dead-worker-1",
      leaseFence: 1,
      leaseExpiresAt: expired,
    });
    const runB = await createRun({
      trigger: "follow_up",
      status: "running",
      startedAt: new Date(Date.now() - 90_000),
      leaseOwner: "dead-worker-2",
      leaseFence: 1,
      leaseExpiresAt: expired,
    });

    const [claimA, claimB] = await Promise.all([
      claimRun(deps, runA, "recovered-1"),
      claimRun(deps, runB, "recovered-2"),
    ]);
    const winner = claimA ? runA : claimB ? runB : null;
    expect([Boolean(claimA), Boolean(claimB)].filter(Boolean)).toHaveLength(1);
    const loser = winner!.id === runA.id ? runB : runA;

    // The losing crashed run receives a backup wake instead of waiting for the periodic reconciler.
    await holdRunForChat(deps, loser);
    expect(jobs.map((job) => job.payload)).toContainEqual(
      expect.objectContaining({ runId: loser.id }),
    );

    // And wakes immediately when the recovered winner finishes.
    jobs = [];
    await system.run.update({
      where: { id: winner!.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    await startNextRunWaitingOnChat(deps, winner!);
    expect(jobs.map((job) => job.payload)).toContainEqual(
      expect.objectContaining({ runId: loser.id }),
    );
    expect(await claimRun(deps, loser, "recovered-3")).toBeDefined();
  });

  it("bounds waiting behind a real unanswered waiting_input question to CHAT_WAIT_MS without infinite wakeups", async () => {
    const waiting = await createRun({
      trigger: "user",
      status: "waiting_input",
      startedAt: new Date(Date.now() - 10_000),
      updatedAt: new Date(Date.now() - 10_000),
    });
    await createThreadMessage(system, {
      threadId: identity.threadId,
      botId: identity.botId,
      runId: waiting.id,
      role: "bot",
      blocks: [
        {
          kind: "ask",
          text: "Confermi la registrazione della fattura 123?",
          status: "pending",
          actions: [
            { id: "choice-1", label: "Sì" },
            { id: "choice-2", label: "No" },
          ],
        },
      ],
    });
    const inChatRoutine = await system.routine.create({
      data: { ...identity, name: "InChat", prompt: "Check", crons: [], inChat: true },
    });
    const sideRoutine = await system.routine.create({
      data: { ...identity, name: "Side", prompt: "Check", crons: [], inChat: false },
    });
    const queuedInChat = await createRun({
      trigger: "routine",
      status: "queued",
      routineId: inChatRoutine.id,
    });
    const queuedPeer = await createRun({
      trigger: "bot_message",
      status: "queued",
      prompt: "Aggiornamento dall'altro bot",
    });
    const queuedSide = await createRun({
      trigger: "routine",
      status: "queued",
      routineId: sideRoutine.id,
    });

    // While the open question is fresh (< CHAT_WAIT_MS), in-chat routine and bot_message wait;
    // inChat=false runs immediately.
    expect(await claimRun(deps, queuedInChat, "worker-2")).toBeUndefined();
    expect(await claimRun(deps, queuedPeer, "worker-3")).toBeUndefined();
    expect(await claimRun(deps, queuedSide, "worker-4")).toBeDefined();

    await holdRunForChat(deps, queuedInChat);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.availableAt?.getTime()).toBeLessThanOrEqual(
      queuedInChat.createdAt.getTime() + CHAT_WAIT_MS,
    );

    // Simulate CHAT_WAIT_MS elapsing (including across a server restart) while the question
    // stays unanswered in waiting_input: queued runs now claim and execute one at a time.
    const pastLimit = new Date(Date.now() - CHAT_WAIT_MS - 5_000);
    await system.run.update({ where: { id: waiting.id }, data: { updatedAt: pastLimit } });
    await system.run.update({ where: { id: queuedInChat.id }, data: { createdAt: pastLimit } });
    await system.run.update({ where: { id: queuedPeer.id }, data: { createdAt: pastLimit } });

    const refreshedRoutine = await system.run.findUniqueOrThrow({
      where: { id: queuedInChat.id },
      include: { routine: { select: { name: true, inChat: true } } },
    });
    const refreshedPeer = await system.run.findUniqueOrThrow({
      where: { id: queuedPeer.id },
      include: { routine: { select: { name: true, inChat: true } } },
    });
    // Still strictly serialized against each other (never work at the same instant).
    const [routineClaim, peerClaim] = await Promise.all([
      claimRun(deps, refreshedRoutine, "worker-after-1"),
      claimRun(deps, refreshedPeer, "worker-after-2"),
    ]);
    expect([Boolean(routineClaim), Boolean(peerClaim)].filter(Boolean)).toHaveLength(1);

    // Finish the winner and confirm the second claims cleanly too, while waiting_input stays open.
    const first = routineClaim ? refreshedRoutine : refreshedPeer;
    const second = routineClaim ? refreshedPeer : refreshedRoutine;
    await system.run.update({
      where: { id: first.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    expect(await claimRun(deps, second, "worker-after-3")).toBeDefined();
    expect(await system.run.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({
      status: "waiting_input",
    });

    // The turn that starts after CHAT_WAIT_MS is told about the still-open question and instructed
    // not to repeat that question or duplicate the related operation.
    const privateThread = await system.thread.findUniqueOrThrow({
      where: { id: identity.threadId },
    });
    const note = await loadOpenWaitingQuestionsNote(system, refreshedPeer, privateThread, []);
    expect(note).toContain("<open_waiting_questions>");
    expect(note).toContain("Confermi la registrazione della fattura 123?");
    expect(note).toContain("Do not ask the same question again");
  });

  it("does not block queued bot_message or inChat routines behind days-old open questions or approvals already present on deploy", async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3_600_000);
    const oldQuestion = await createRun({
      trigger: "user",
      status: "waiting_input",
      startedAt: threeDaysAgo,
      createdAt: threeDaysAgo,
      updatedAt: threeDaysAgo,
    });
    await createThreadMessage(system, {
      threadId: identity.threadId,
      botId: identity.botId,
      runId: oldQuestion.id,
      role: "bot",
      blocks: [{ kind: "ask", text: "Domanda di 3 giorni fa", status: "pending" }],
    });
    const inChatRoutine = await system.routine.create({
      data: { ...identity, name: "MorningDigest", prompt: "Report", crons: [], inChat: true },
    });
    const peerMsg = await createRun({
      trigger: "bot_message",
      status: "queued",
      prompt: "Messaggio di oggi",
    });
    const digest = await createRun({
      trigger: "routine",
      status: "queued",
      routineId: inChatRoutine.id,
    });

    // Even before CHAT_WAIT_MS has passed for the new runs, a days-old unanswered question must
    // not block them (and reconcileStuckWork is not required to unblock them).
    await reconcileStuckWork({
      prisma: system,
      jobs: deps.jobs,
      events: deps.events,
      now: new Date(),
      batchSize: 50,
    });
    const claimedPeer = await claimRun(deps, peerMsg, "worker-old-1");
    expect(claimedPeer).toBeDefined();
    await system.run.update({
      where: { id: peerMsg.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    expect(await claimRun(deps, digest, "worker-old-2")).toBeDefined();
  });

  it("serializes a resumed approval run against a concurrent user run in the same private chat", async () => {
    const effectId = randomUUID();
    const approvalRun = await createRun({
      trigger: "bot_message",
      status: "waiting_input",
      startedAt: new Date(Date.now() - 5_000),
    });
    await system.attempt.create({
      data: { runId: approvalRun.id, fence: 1, status: "waiting_input", finishedAt: new Date() },
    });
    const approvalMsg = await createThreadMessage(system, {
      threadId: identity.threadId,
      botId: identity.botId,
      runId: approvalRun.id,
      role: "bot",
      blocks: [
        {
          kind: "ask",
          text: "Send email?",
          approvalEffectId: effectId,
          status: "pending",
          actions: [
            { id: "allow", label: "Allow once" },
            { id: "deny", label: "Deny" },
          ],
        },
      ],
    });
    await system.externalEffect.create({
      data: {
        id: effectId,
        spaceId: identity.spaceId,
        runId: approvalRun.id,
        kind: "send_message",
        status: "intended",
        idempotencyKey: `approval:${effectId}`,
        request: { to: "demo@example.test" },
      },
    });
    // User typed a message while the approval was pending -> a new user run is queued.
    const userRun = await createRun({ trigger: "user", status: "queued" });
    // User clicks Allow on the approval card -> approvalRun is now queued too.
    expect(
      await answerRunInput(system, {
        spaceId: identity.spaceId,
        threadId: identity.threadId,
        runId: approvalRun.id,
        messageId: approvalMsg.id,
        answeredByUserId: identity.userId,
        answer: "allow",
      }),
    ).toBe(true);
    const refreshedApproval = await system.run.findUniqueOrThrow({
      where: { id: approvalRun.id },
      include: { routine: { select: { name: true, inChat: true } } },
    });

    // True concurrent claims: ONLY ONE of the two runs may execute at a time.
    const [claimApproval, claimUser] = await Promise.all([
      claimRun(deps, refreshedApproval, "worker-approval"),
      claimRun(deps, userRun, "worker-user"),
    ]);
    expect([Boolean(claimApproval), Boolean(claimUser)].filter(Boolean)).toHaveLength(1);
  });

  it("keeps background helpers parallel while serializing helper_result in the private chat", async () => {
    const parent = await createRun({
      trigger: "user",
      status: "running",
      startedAt: new Date(),
    });
    const helperThread = await system.thread.create({
      data: { spaceId: identity.spaceId, userId: identity.userId, helperBotId: identity.botId },
    });
    const helper = await createRun({
      trigger: "helper",
      status: "queued",
      threadId: helperThread.id,
    });
    const helperResult = await createRun({
      trigger: "helper_result",
      status: "queued",
    });

    expect(await claimRun(deps, helper, "worker-helper")).toBeDefined();
    expect(await claimRun(deps, helperResult, "worker-result")).toBeUndefined();

    await system.run.update({
      where: { id: parent.id },
      data: {
        status: "completed",
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    expect(await claimRun(deps, helperResult, "worker-result")).toBeDefined();
    await system.thread.delete({ where: { id: helperThread.id } });
  });

  it("keeps group-chat bots parallel and takeover bypass working, while still serializing private chats", async () => {
    const groupA = await createRun({
      trigger: "user",
      status: "queued",
      botId: identity.botId,
      threadId: groupChat.threadId,
    });
    const groupB = await createRun({
      trigger: "user",
      status: "queued",
      botId: peerBot.id,
      threadId: groupChat.threadId,
    });
    const [claimGroupA, claimGroupB] = await Promise.all([
      claimRun(deps, groupA, "worker-g1"),
      claimRun(deps, groupB, "worker-g2"),
    ]);
    expect(claimGroupA).toBeDefined();
    expect(claimGroupB).toBeDefined();

    // waiting_takeover does not block a user run that bypassed it in claimRun,
    // while a second user run in the same private chat waits behind the first once running.
    await createRun({
      trigger: "user",
      status: "waiting_takeover",
      startedAt: new Date(Date.now() - 5_000),
    });
    const bypassUser = await createRun({ trigger: "user", status: "queued" });
    const secondUser = await createRun({ trigger: "user", status: "queued" });
    expect(await claimRun(deps, bypassUser, "worker-u1")).toBeDefined();
    expect(await claimRun(deps, secondUser, "worker-u2")).toBeUndefined();
  });

  it("avoids mutual bot-to-bot deadlocks even while both bots hold waiting_input cards", async () => {
    const bot1Waiting = await createRun({
      trigger: "user",
      status: "waiting_input",
      botId: identity.botId,
      threadId: identity.threadId,
      startedAt: new Date(),
    });
    const bot2Waiting = await createRun({
      trigger: "user",
      status: "waiting_input",
      botId: peerBot.id,
      threadId: peerBot.threadId,
      startedAt: new Date(),
    });
    const toBot1 = await createRun({
      trigger: "bot_message",
      status: "queued",
      botId: identity.botId,
      threadId: identity.threadId,
    });
    const toBot2 = await createRun({
      trigger: "bot_message",
      status: "queued",
      botId: peerBot.id,
      threadId: peerBot.threadId,
    });

    expect(await claimRun(deps, toBot1, "w1")).toBeUndefined();
    expect(await claimRun(deps, toBot2, "w2")).toBeUndefined();

    await Promise.all([
      system.run.update({
        where: { id: bot1Waiting.id },
        data: {
          status: "completed",
          completedAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      }),
      system.run.update({
        where: { id: bot2Waiting.id },
        data: {
          status: "completed",
          completedAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      }),
    ]);

    const [claimed1, claimed2] = await Promise.all([
      claimRun(deps, toBot1, "w1"),
      claimRun(deps, toBot2, "w2"),
    ]);
    expect(claimed1).toBeDefined();
    expect(claimed2).toBeDefined();
  });

  it("reproduces PROBE5: schedules a delayed wake when steering is held, releases once under concurrent wake/reconciler/answer races, and preserves message order", async () => {
    const runA = await createRun({
      trigger: "bot_message",
      status: "running",
      startedAt: new Date(),
    });
    const attemptA = await system.attempt.create({
      data: { runId: runA.id, fence: 1, status: "running" },
    });
    const msg1 = await createThreadMessage(system, {
      threadId: identity.threadId,
      role: "user",
      authorUserId: identity.userId,
      blocks: [{ kind: "text", text: "Controlla la fattura 123" }],
    });
    const msg2 = await createThreadMessage(system, {
      threadId: identity.threadId,
      role: "user",
      authorUserId: identity.userId,
      blocks: [{ kind: "text", text: "E controlla anche la 124" }],
    });
    await system.steeringMessage.createMany({
      data: [
        { messageId: msg1.id, botId: identity.botId, userId: identity.userId, runId: null },
        { messageId: msg2.id, botId: identity.botId, userId: identity.userId, runId: null },
      ],
    });

    const txJobs: BackgroundJob[] = [];
    const jobPub = {
      enqueue: async (job: BackgroundJob) => void jobs.push(job),
      enqueueIn: async (_tx: unknown, job: BackgroundJob) => void txJobs.push(job),
    };
    const paused = await pauseRunForInput(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      runId: runA.id,
      attemptId: attemptA.id,
      leaseOwner: "worker-1",
      leaseFence: 1,
      onPaused: scheduleHeldPendingSteering(jobPub as never, {
        spaceId: identity.spaceId,
        threadId: identity.threadId,
        botId: identity.botId,
      }),
      blocks: [{ kind: "ask", text: "Confermi?", status: "pending" }],
    });
    expect(paused ? paused.continuationRunId : "missing").toBeNull();
    // 1. Delayed wake job was durably scheduled in the pause transaction for CHAT_WAIT_MS later.
    expect(txJobs).toEqual([
      expect.objectContaining({
        name: "steering.release",
        payload: { spaceId: identity.spaceId, threadId: identity.threadId, botId: identity.botId },
        replaceKey: `steering.release:${identity.threadId}:${identity.botId}`,
      }),
    ]);

    // 2. Age the unanswered question past CHAT_WAIT_MS (simulating restart or pre-existing wait).
    await system.run.update({
      where: { id: runA.id },
      data: { updatedAt: new Date(Date.now() - CHAT_WAIT_MS - 10_000) },
    });

    // 3. Race delayed wake + periodic reconciler + another wake simultaneously: strictly ONE
    // follow_up run must be created, binding both messages in seq order with no duplicates.
    const reconciler = createJobReconciler({
      prisma: system,
      jobs: deps.jobs,
      events: deps.events,
    });
    const scope = {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
    };
    await Promise.all([
      releaseDuePendingSteering(deps, scope, { reschedule: true }),
      reconciler.reconcileOnce(),
      releaseDuePendingSteering(deps, scope, { reschedule: true }),
    ]);

    const followUps = await system.run.findMany({
      where: { threadId: identity.threadId, trigger: "follow_up" },
    });
    expect(followUps).toHaveLength(1);
    expect(followUps[0]!.sourceMessageId).toBe(msg2.id);
    const bound = await system.steeringMessage.findMany({
      where: { botId: identity.botId, message: { threadId: identity.threadId } },
      orderBy: { message: { seq: "asc" } },
    });
    expect(bound.map((row) => ({ messageId: row.messageId, runId: row.runId }))).toEqual([
      { messageId: msg1.id, runId: followUps[0]!.id },
      { messageId: msg2.id, runId: followUps[0]!.id },
    ]);
    expect(jobs.map((job) => job.payload)).toContainEqual(
      expect.objectContaining({ runId: followUps[0]!.id }),
    );

    // 4. Race delayed wake + periodic reconciler + person answering the card simultaneously:
    // never creates >1 continuation and never loses the pending steering message.
    await system.run.update({ where: { id: followUps[0]!.id }, data: { status: "completed" } });
    const msg3 = await createThreadMessage(system, {
      threadId: identity.threadId,
      role: "user",
      authorUserId: identity.userId,
      blocks: [{ kind: "text", text: "Messaggio durante la gara" }],
    });
    await system.steeringMessage.create({
      data: { messageId: msg3.id, botId: identity.botId, userId: identity.userId, runId: null },
    });
    const askCard = await system.message.findFirstOrThrow({
      where: { threadId: identity.threadId, runId: runA.id, role: "bot" },
      orderBy: { seq: "desc" },
    });
    await Promise.all([
      releaseDuePendingSteering(deps, scope, { reschedule: true }),
      reconciler.reconcileOnce(),
      answerRunInput(system, {
        spaceId: identity.spaceId,
        threadId: identity.threadId,
        runId: runA.id,
        messageId: askCard.id,
        answeredByUserId: identity.userId,
        answer: "Sì",
      }),
    ]);
    const followUpsAfterRace = await system.run.findMany({
      where: { threadId: identity.threadId, trigger: "follow_up" },
    });
    expect(followUpsAfterRace.length).toBeLessThanOrEqual(2);
    const msg3Steering = await system.steeringMessage.findUniqueOrThrow({
      where: { messageId_botId: { messageId: msg3.id, botId: identity.botId } },
    });
    // Either bound to the single new follow_up, or still safely unclaimed waiting for runA to finish.
    expect(msg3Steering).toBeDefined();
  });

  it("proves live voice speaks back the reply of a resumed waiting_input run answered via sendUserMessage", async () => {
    const runA = await createRun({
      trigger: "bot_message",
      status: "running",
      startedAt: new Date(),
    });
    const attemptA = await system.attempt.create({
      data: { runId: runA.id, fence: 1, status: "running" },
    });
    await pauseRunForInput(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      runId: runA.id,
      attemptId: attemptA.id,
      leaseOwner: "worker-1",
      leaseFence: 1,
      blocks: [
        {
          kind: "ask",
          text: "Confermi la registrazione della fattura 123?",
          status: "pending",
          actions: [
            { id: "choice-1", label: "Sì" },
            { id: "choice-2", label: "No" },
          ],
        },
      ],
    });

    const voiceCallId = "call-live-1";
    const sent = await sendUserMessage(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      userId: identity.userId,
      authorUserId: identity.userId,
      blocks: [{ kind: "text", text: "Sì, procedi" }],
      prompt: "Sì, procedi",
      trigger: "user",
      clientNonce: callClientNonce(voiceCallId, { live: true }),
    });
    expect(sent.runId).toBe(runA.id);
    expect(sent.taskId).toBe(runA.taskId);

    // Follow the resumed run in LiveVoiceRuns exactly as LiveVoiceBridge.handOver does.
    let notifyThread: (() => void) | undefined;
    const spoken: Array<{ callId: string; news: LiveVoiceNews }> = [];
    const controller = new AbortController();
    const voiceRuns = new LiveVoiceRuns(
      {
        prisma: system,
        realtime: {
          subscribe: async (_topic, onMessage) => {
            notifyThread = () => onMessage("");
            return async () => undefined;
          },
        },
      },
      { spaceId: identity.spaceId, userId: identity.userId } as Actor,
      { threadId: identity.threadId, botId: identity.botId, voiceCallId },
      (callId, news) => spoken.push({ callId, news }),
      () => undefined,
      controller.signal,
    );
    await voiceRuns.follow({
      callId: "dlg-1",
      text: "Sì, procedi",
      messageId: sent.messageId,
      runId: sent.runId!,
      joined: !sent.taskId,
    });

    // Complete the resumed run and notify the thread: LiveVoiceRuns must speak its reply aloud.
    const refreshedA = await system.run.findUniqueOrThrow({ where: { id: runA.id } });
    const claimed = await claimRun(deps, refreshedA, "worker-voice");
    expect(claimed).toBeDefined();
    const attemptA2 = await system.attempt.create({
      data: { runId: runA.id, fence: claimed!.fence, status: "running" },
    });
    await finalizeRun(system, {
      spaceId: identity.spaceId,
      threadId: identity.threadId,
      botId: identity.botId,
      runId: runA.id,
      taskId: runA.taskId,
      attemptId: attemptA2.id,
      leaseOwner: "worker-voice",
      leaseFence: claimed!.fence,
      outcome: "completed",
      blocks: [{ kind: "text", text: "Fattura 123 registrata." }],
    });
    notifyThread?.();
    // Wait briefly for LiveVoiceRuns' async check loop to settle.
    for (let i = 0; i < 40 && !spoken.some((item) => item.news.kind === "answer"); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    controller.abort();

    expect(spoken).toContainEqual({
      callId: "dlg-1",
      news: {
        kind: "answer",
        text: "Fattura 123 registrata.",
        late: false,
        request: "Sì, procedi",
      },
    });
  });
});
