import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  RealtimeVoiceEvent,
  RealtimeVoiceSession,
  RealtimeVoiceSessionRequest,
} from "@secondfire/adapter-kit";
import type { Actor, MessageBlock } from "@secondfire/contracts";
import type { LiveVoiceServerMessage } from "@secondfire/contracts/voice-live";
import type { LiveThreadSnapshot, ThreadHistory, ThreadSnapshotEvent } from "@secondfire/core";
import { BACKGROUND_HELPER_TRIGGER } from "@secondfire/core";
import type { Run } from "@secondfire/db";
import {
  appendEventInTransaction,
  createDb,
  createThreadEvents,
  createThreadMessageInTransaction,
  lastEventWithLateLines,
  storedMessageBlocks,
} from "@secondfire/db";
import { expect, vi } from "vitest";
import { WebSocket } from "ws";
import { InMemoryRealtimeFanout } from "../notifications/realtime.js";
import { fakeJobs, phoneCallFixture } from "../phone-calls/phone-call.test-support.js";
import { returnHelperOutcome, startBackgroundHelper } from "../tasks/background-helpers.js";
import { LiveVoiceBridge } from "./live-voice-bridge.js";
import { marked, TestDevice } from "./secondfire-call-device.test-support.js";

const SLOW = { timeout: 10_000 };

/**
 * Makes a sound and waits until its place in the chat is taken, as the answer comes well after it.
 * Places are taken behind lines still being written, so wait until the chat stops moving.
 */
export async function placed(
  call: { nextPlace(): Promise<number> },
  sound: () => void,
): Promise<void> {
  let last = await call.nextPlace();
  sound();
  let moved = false;
  await vi.waitFor(
    async () => {
      const next = await call.nextPlace();
      const still = next === last;
      moved ||= !still;
      last = next;
      expect(moved && still).toBe(true);
    },
    { ...SLOW, interval: 300 },
  );
}

interface ToolResult {
  callId: string;
  output: string;
  respond: boolean;
}

let marks = 0;

/** A voice service that says and hears what the test makes it. */
class TestVoice implements RealtimeVoiceSession {
  constructor(
    readonly request: Omit<RealtimeVoiceSessionRequest, "apiKey">,
    readonly delegates: boolean,
    /** Of every session of the call. */
    readonly toolResults: ToolResult[],
  ) {}
  appendAudio = () => true;
  appendText = () => true;
  instruct() {}
  toolResult(callId: string, output: string, respond: boolean) {
    this.toolResults.push({ callId, output, respond });
  }
  async close() {}
  emit(event: RealtimeVoiceEvent) {
    this.request.onEvent(event);
  }
  start(itemId?: string) {
    this.emit({ type: "speech_started", itemId });
  }
  /** New words of the caller: the whole of the line so far, as every service reports it. */
  words(line: string) {
    this.request.onCaption?.("party", line);
    if (this.delegates) this.emit({ type: "party_speaking" });
  }
  hear(text: string, itemId?: string) {
    this.emit({ type: "transcript", speaker: "party", text, itemId });
  }
  /** Gives the mark of this sound, which a device reports once it has played it. */
  sound(ms = 0, itemId?: string) {
    marks += 1;
    this.emit({ type: "audio", payload: marked(ms, marks), itemId });
    return marks;
  }
  /** All of the line's sound was made. */
  soundDone(itemId: string) {
    this.emit({ type: "audio_done", itemId });
  }
  say(text: string, relayed = false, itemId?: string) {
    this.emit({ type: "transcript", speaker: "agent", text, relayed, itemId });
  }
  handOver(callId: string) {
    this.emit({ type: "delegation", callId });
  }
  ask(callId: string, request: string) {
    const args = JSON.stringify({ request });
    this.emit({ type: "tool_call", callId, name: "ask_bot", arguments: args });
  }
}

/** Live calls on a database, with nothing outside this process. */
export function liveCallFixture() {
  const db = phoneCallFixture();
  // The bridge has connections of its own, so a test can tell when it has nothing left to write.
  let own: ReturnType<typeof createDb> | undefined;
  const open: (() => Promise<void>)[] = [];

  /**
   * `app`: "new" reports what it played, "older" does not, "oldest" cannot take a call back either.
   */
  async function connect({
    delegates = true,
    app = "new" as "new" | "older" | "oldest",
    openVoice = undefined as
      | ((request: Omit<RealtimeVoiceSessionRequest, "apiKey">) => Promise<RealtimeVoiceSession>)
      | undefined,
  } = {}) {
    own ??= createDb(process.env.DATABASE_URL ?? "", { encryptContent: true });
    const { prisma, pool } = own;
    const { fixture } = db;
    const { id: seedRun, threadId, botId, userId, spaceId } = await db.seed();
    await fixture(async () => {
      await prisma.run.update({ where: { id: seedRun }, data: { status: "completed" } });
      const { organizationId } = await prisma.space.findUniqueOrThrow({ where: { id: spaceId } });
      const owner = { userId, organizationId, role: "owner", createdAt: new Date() };
      await prisma.member.create({ data: { id: `${userId}-member`, ...owner } });
      await prisma.spaceMember.create({ data: { id: `${userId}-space`, spaceId, ...owner } });
    });
    const realtime = new InMemoryRealtimeFanout();
    let voice: TestVoice | undefined;
    const toolResults: ToolResult[] = [];
    const events = createThreadEvents(prisma, realtime);
    const jobs = fakeJobs();
    const bridge = new LiveVoiceBridge({
      ...{ prisma, events, jobs },
      realtime,
      authenticate: async () => ({ userId, spaceId }) as Actor,
      trustedOrigin: () => true,
      resolveBotThread: async () => ({ botId, threadId }),
      openRealtime: async (_actor, request) => {
        if (openVoice) return { provider: "test", session: await openVoice(request) };
        voice = new TestVoice(request, delegates, toolResults);
        return { provider: "test", session: voice };
      },
    });
    const http = createServer();
    http.on("upgrade", bridge.handleUpgrade);
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const { port } = http.address() as AddressInfo;
    const dial = (query: string, callId = "call-1") => {
      const client = new WebSocket(
        `ws://127.0.0.1:${port}/api/voice/live?botId=${botId}&callId=${callId}${query}`,
      );
      const got: LiveVoiceServerMessage[] = [];
      client.on("message", (raw) => got.push(JSON.parse(raw.toString())));
      open.push(async () => client.terminate());
      return { client, got };
    };
    const { client, got } = dial(app === "oldest" ? "" : "&resume=offer");
    const device = new TestDevice(client, app === "new");
    open.push(async () => {
      device.close();
      await bridge.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    });
    await vi.waitFor(
      () => expect(got).toContainEqual(expect.objectContaining({ type: "ready" })),
      SLOW,
    );

    /**
     * Waits until the call has written all it can write by itself. Between two writes it seals
     * text off the main thread, for a few of these moments, or more on a busy machine.
     */
    const idle = async () => {
      for (let calm = 0; calm < 25; ) {
        await new Promise((resolve) => setTimeout(resolve, 1));
        calm = pool.waitingCount || pool.idleCount < pool.totalCount ? 0 : calm + 1;
      }
    };
    await idle();

    const rows = (where = {}) =>
      fixture(async () => {
        const messages = await prisma.message.findMany({
          where: { threadId, ...where },
          orderBy: { seq: "asc" },
        });
        return messages.map((message) => {
          const blocks = storedMessageBlocks(message) as MessageBlock[];
          const text = blocks.flatMap((block) => (block.kind === "text" ? [block.text] : []));
          const role = message.role as "user" | "bot";
          return {
            ...{ id: message.id, seq: message.seq, role, blocks },
            text: text.join(" ") || blocks[0]!.kind,
          };
        });
      });
    /** Anyone else who writes in the chat: the bot's run, or the same person elsewhere. */
    const write = (role: "user" | "bot", text: string, runId?: string) =>
      fixture(() =>
        prisma.$transaction(async (tx) => {
          const blocks = [{ kind: "text" as const, text }];
          const message = await createThreadMessageInTransaction(tx, {
            ...{ threadId, role, blocks, runId },
            ...(role === "bot" ? { botId } : { authorUserId: userId }),
          });
          await appendEventInTransaction(tx, {
            ...{ spaceId, threadId, botId, runId, type: "thread.message.created" },
            payload: { messageId: message.id, role, blocks },
          });
        }),
      );
    /** The bot answers and its run ends, as the worker does it. */
    const answer = async (text: string, before?: (runId: string) => Promise<void>) => {
      // The bot answers only a request that was saved, however long that took.
      const run = await vi.waitFor(
        () =>
          fixture(() =>
            prisma.run.findFirstOrThrow({
              where: { threadId, status: "queued", trigger: { not: BACKGROUND_HELPER_TRIGGER } },
              orderBy: { createdAt: "asc" },
            }),
          ),
        SLOW,
      );
      await before?.(run.id);
      await write("bot", text, run.id);
      await fixture(async () => {
        const claimed = { claimedAt: new Date() };
        await prisma.steeringMessage.updateMany({ where: { runId: run.id }, data: claimed });
        await prisma.run.update({ where: { id: run.id }, data: { status: "completed" } });
      });
      await realtime.publish(`thread:${threadId}`, "1");
      await idle();
    };
    return {
      /** Its newest session. */
      get voice() {
        return voice!;
      },
      /** The session breaks off, late enough to be renewed, and another takes the call over. */
      renew: async () => {
        const before = voice!;
        const now = Date.now;
        const later = vi.spyOn(Date, "now").mockImplementation(() => now() + 20_000);
        before.emit({ type: "closed", renewable: true });
        later.mockRestore();
        await vi.waitFor(() => expect(voice).not.toBe(before), SLOW);
        await idle();
      },
      client,
      device,
      got,
      idle,
      rows,
      chat: async () => (await rows()).map(({ role, text }) => `${role}: ${text}`),
      runs: () =>
        fixture(() =>
          prisma.run.findMany({
            where: { threadId, id: { not: seedRun } },
            orderBy: { createdAt: "asc" },
            select: { id: true, prompt: true, status: true },
          }),
        ),
      steered: () => fixture(() => prisma.steeringMessage.findMany({ where: { botId } })),
      answer: (text: string) => answer(text),
      /** The bot gives its work to a helper and says so; gives what brings the helper's result. */
      answerThroughHelper: async (text: string) => {
        let helper = { id: "" } as Run;
        await answer(text, (runId) =>
          fixture(async () => {
            const [run, bot, thread] = await Promise.all([
              prisma.run.findUniqueOrThrow({ where: { id: runId } }),
              prisma.bot.findUniqueOrThrow({ where: { id: botId } }),
              prisma.thread.findUniqueOrThrow({ where: { id: threadId } }),
            ]);
            const deps = { prisma, events, jobs };
            const started = await startBackgroundHelper(
              { ...{ deps, run, runId, bot, thread }, secrets: [] } as never,
              {
                ...{ name: "Helper", task: "Work", instructions: "" },
                ...{ modelProvider: "", modelId: "", executionId: "helper", effectKey: runId },
              },
            );
            if (!("id" in started)) throw new Error("The helper did not start");
            helper = await prisma.run.findFirstOrThrow({ where: { sourceMessageId: started.id } });
          }),
        );
        return async (result: string) => {
          await fixture(async () => {
            await prisma.run.update({ where: { id: helper.id }, data: { status: "completed" } });
            const done = { status: "completed" as const, text: result };
            await returnHelperOutcome({ prisma, events, jobs }, helper, done);
          });
          await answer(result);
        };
      },
      type: (text: string) => write("user", text),
      unread: () =>
        fixture(async () => {
          const where = { threadId_userId: { threadId, userId } };
          return (await prisma.threadRead.findUnique({ where }))?.unread ?? false;
        }),
      /** What a device gets when it opens the chat, or scrolls back to `before`. */
      page: async (size: number, before?: number): Promise<ThreadHistory<TestRow>> => {
        const all = await rows(before === undefined ? {} : { seq: { lt: before } });
        const messages = all.slice(-size);
        const olderCursor = all.length > size ? messages[0]!.seq : null;
        return { threadId, messages, olderCursor };
      },
      /** What the server tells a chat that is read again: the last event, and lines it can lack. */
      lastEvent: (since: number | null) =>
        fixture(() => prisma.$transaction((tx) => lastEventWithLateLines(tx, threadId, since))),
      eventsAfter: (cursor: number) =>
        fixture(async () => {
          const saved = await prisma.event.findMany({
            where: { threadId, seq: { gt: cursor } },
            orderBy: { seq: "asc" },
          });
          return saved.map(
            (event) => ({ ...event, createdAt: event.createdAt.toISOString() }) as never as Told,
          );
        }),
      hangUp: async () => {
        device.hangUp();
        await vi.waitFor(() => expect(client.readyState).toBe(client.CLOSED), SLOW);
        await idle();
      },
      /** Everything sent to the device so far has arrived there. */
      arrived: async () => {
        const pong = once(client, "pong");
        client.ping();
        await pong;
      },
      drop: async () => {
        device.lose();
        await vi.waitFor(() => expect(client.readyState).toBe(client.CLOSED), SLOW);
      },
      comeBack: async (spoke = false) => {
        const ready = got.find((message) => message.type === "ready");
        const back = dial("&resume=return");
        await once(back.client, "open");
        device.returns(back.client, ready?.resume?.token ?? "", spoke);
        await vi.waitFor(
          () => expect(back.got).toContainEqual(expect.objectContaining({ type: "returned" })),
          SLOW,
        );
        return {
          hangUp: async () => {
            device.hangUp();
            await vi.waitFor(() => expect(back.client.readyState).toBe(back.client.CLOSED), SLOW);
            await idle();
          },
        };
      },
      /** Another device of the same person, on a call of its own with the bot. */
      otherDevice: async () => {
        const other = dial("&resume=offer", "call-2");
        const its = new TestDevice(other.client);
        open.push(async () => its.close());
        await vi.waitFor(
          () => expect(other.got).toContainEqual(expect.objectContaining({ type: "ready" })),
          SLOW,
        );
        return its;
      },
    };
  }

  return {
    connect,
    endCalls: async () => {
      for (const end of open.splice(0).reverse()) await end();
    },
    close: async () => {
      await own?.prisma.$disconnect();
      await own?.pool.end();
      await db.close();
    },
  };
}

export type TestCall = Awaited<ReturnType<ReturnType<typeof liveCallFixture>["connect"]>>;
export type TestRow = LiveThreadSnapshot["messages"][number] & { text?: string };
type Told = ThreadSnapshotEvent & { seq: number };
