import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { SandboxProvider } from "@secondfire/adapter-kit";
import type { Actor } from "@secondfire/contracts";
import {
  createThreadEvents,
  createThreadMessageInTransaction,
  storedMessageBlocks,
} from "@secondfire/db";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { LiveVoiceBridge } from "../../../calls/live-voice-bridge.js";
import { InMemoryRealtimeFanout } from "../../../notifications/realtime.js";
import {
  fakeJobs,
  phoneCallFixture,
  postgresOnly,
} from "../../../phone-calls/phone-call.test-support.js";
import { STOPPED_BY_MESSAGE_NOTE, stopThreadRuns } from "../../../runs/lifecycle/thread-stop.js";
import { openElevenLive } from "./secondfire-live.js";
import { context, elevenFixture } from "./secondfire-live.test-support.js";

describe.skipIf(!postgresOnly)("continuous bot chat", () => {
  const db = phoneCallFixture();
  const close: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const end of close.splice(0)) await end();
    vi.unstubAllGlobals();
  });
  afterAll(() => db.close());

  async function connect(reserved = false) {
    const { prisma, fixture } = db;
    const run = await db.seed();
    const { userId, spaceId, threadId, botId } = run;
    await fixture(async () => {
      const { organizationId } = await prisma.space.findUniqueOrThrow({ where: { id: spaceId } });
      const owner = { userId, organizationId, role: "owner", createdAt: new Date() };
      await prisma.member.create({ data: { id: `${userId}-org-member`, ...owner } });
      await prisma.spaceMember.create({
        data: { id: `${userId}-space-member`, spaceId, ...owner },
      });
    });
    const agent = elevenFixture();
    const realtime = new InMemoryRealtimeFanout();
    const events = createThreadEvents(prisma, realtime);
    const guards = { restricted: reserved, teaching: false, moved: false, revoked: false };
    const bridge = new LiveVoiceBridge({
      prisma,
      events,
      jobs: fakeJobs(),
      realtime,
      trustedOrigin: () => true,
      authenticate: async () => ({ userId, spaceId }) as Actor,
      resolveBotThread: async () => {
        if (guards.restricted) throw new Error("Reserved chat");
        return { botId, threadId: guards.moved ? "other" : threadId };
      },
      assertCanSend: async () => {
        if (guards.teaching) throw new Error("Teaching in progress");
      },
      stopWork: async (actor, id) => {
        if (guards.revoked) throw new Error(agent.apiKey);
        await stopThreadRuns({ prisma, events, sandbox: {} as SandboxProvider }, actor, {
          kind: "bot",
          botId: id,
          threadId,
          onlyUserId: actor.userId,
        });
      },
      openRealtime: async (_, request) => ({
        provider: "elevenlabs",
        session: await openElevenLive({ ...request, apiKey: agent.apiKey }, context, agent.connect),
      }),
    });
    const http = createServer();
    http.on("upgrade", bridge.handleUpgrade);
    await new Promise<void>((resolve) => http.listen(0, "localhost", resolve));
    const port = (http.address() as AddressInfo).port;
    const client = new WebSocket(`ws://localhost:${port}/api/voice/live?botId=${botId}`);
    const received: { type: string }[] = [];
    client.on("message", (data) => received.push(JSON.parse(data.toString())));
    close.push(async () => {
      await bridge.close();
      client.terminate();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    });
    await vi.waitFor(() =>
      expect(received[0]).toMatchObject({ type: reserved ? "closed" : "ready" }),
    );
    const where = { id: run.id };
    return {
      ...agent,
      guards,
      run,
      notes: () =>
        fixture(async () =>
          (await prisma.message.findMany({ where: { threadId, role: "system" } })).flatMap(
            storedMessageBlocks,
          ),
        ),
      client,
      received,
      status: () => fixture(async () => (await prisma.run.findUniqueOrThrow({ where })).status),
      waitForCard: () =>
        fixture(async () => {
          await prisma.run.update({ where, data: { status: "waiting_input" } });
          const card = await prisma.$transaction((tx) =>
            createThreadMessageInTransaction(tx, {
              threadId,
              botId,
              runId: run.id,
              role: "bot",
              blocks: [
                {
                  kind: "ask",
                  text: "Open the document?",
                  status: "pending",
                  approvalEffectId: "test-computer-effect",
                  actions: [
                    { id: "allow", label: "Confirm" },
                    { id: "deny", label: "Stop" },
                  ],
                },
              ],
            }),
          );
          return () =>
            fixture(
              async () =>
                storedMessageBlocks(
                  await prisma.message.findUniqueOrThrow({ where: { id: card.id } }),
                )[0],
            );
        }),
      words: () =>
        fixture(async () => {
          const messages = await prisma.message.findMany({
            where: { threadId, role: "user" },
            orderBy: { seq: "asc" },
          });
          return messages.map((message) => storedMessageBlocks(message)[0]);
        }),
    };
  }

  it("steers a running bot, keeps approval on screen and cancels work on spoken Stop", async () => {
    const call = await connect();
    expect(call.frames[0]).toMatchObject({ dynamic_variables: { bot_name: "Caller" } });
    call.hear("Cerca il fascicolo", 1);
    await vi.waitFor(async () =>
      expect(await call.words()).toEqual([{ kind: "text", text: "Cerca il fascicolo" }]),
    );
    expect(await call.status()).toBe("running");
    const card = await call.waitForCard();
    call.hear("Sì, confermo", 2);
    call.emit({ type: "client_tool_call", client_tool_call: { tool_name: "approve" } });
    await vi.waitFor(async () => expect(await call.words()).toHaveLength(2));
    expect(await call.status()).toBe("waiting_input");
    expect(await card()).toMatchObject({ kind: "ask", status: "pending" });
    call.hear("Stop!", 3);
    await vi.waitFor(async () => expect(await call.status()).toBe("cancelled"));
    expect(await call.words()).toHaveLength(2);
    expect(await call.notes()).toContainEqual({ kind: "meta", text: STOPPED_BY_MESSAGE_NOTE });
    expect(JSON.stringify(call.received)).not.toContain(call.apiKey);
  });

  it("prevents a pending handoff from restarting work after Stop", async () => {
    const call = await connect();
    call.hear("Apri il documento", 1);
    call.hear("Stop", 2);
    await vi.waitFor(async () => expect(await call.status()).toBe("cancelled"));
    expect(await call.words()).toEqual([]);
  });

  it.each([
    ["restricted", "Ferma!"],
    ["teaching", "FERMATI."],
    ["moved", "basta…"],
  ] as const)("still stops when sending is blocked by %s", async (guard, words) => {
    const call = await connect();
    call.guards[guard] = true;
    call.hear(words, 1);
    await vi.waitFor(async () => expect(await call.status()).toBe("cancelled"));
    expect(await call.words()).toEqual([]);
  });

  it("keeps ordinary sentences containing Stop words as instructions", async () => {
    const call = await connect();
    call.hear("Basta una copia", 1);
    await vi.waitFor(async () => expect(await call.words()).toHaveLength(1));
    expect(await call.status()).toBe("running");
  });

  it("reports failed spoken Stop without leaking the underlying error", async () => {
    const call = await connect();
    call.guards.revoked = true;
    call.hear("stop", 1);
    await vi.waitFor(() =>
      expect(call.received.at(-1)).toMatchObject({
        type: "closed",
        error: expect.stringContaining("Stop"),
      }),
    );
    expect(JSON.stringify(call.received)).not.toContain(call.apiKey);
    expect(await call.status()).toBe("running");
  });

  it.each(["button", "speech"])(
    "only stops the caller's runs and steering by %s",
    async (source) => {
      const call = await connect();
      const { prisma, fixture } = db;
      const { botId, threadId, spaceId, userId } = call.run;
      const other = (await db.seed()).userId;
      const otherRun = await fixture(async () => {
        const task = await prisma.task.create({
          data: { botId, threadId, spaceId, userId: other, prompt: "Other", status: "running" },
        });
        const run = await prisma.run.create({
          data: {
            botId,
            threadId,
            spaceId,
            userId: other,
            taskId: task.id,
            status: "queued",
            trigger: "user_message",
          },
        });
        for (const authorUserId of [userId, other]) {
          const message = await prisma.$transaction((tx) =>
            createThreadMessageInTransaction(tx, {
              threadId,
              authorUserId,
              role: "user",
              blocks: [{ kind: "text", text: "Pending" }],
            }),
          );
          await prisma.steeringMessage.create({
            data: { botId, userId: authorUserId, messageId: message.id },
          });
        }
        return run;
      });
      if (source === "button") call.client.send(JSON.stringify({ type: "end", stop: true }));
      else call.hear("Stop", 1);
      await vi.waitFor(async () => expect(await call.status()).toBe("cancelled"));
      await fixture(async () => {
        expect((await prisma.run.findUniqueOrThrow({ where: { id: otherRun.id } })).status).toBe(
          "queued",
        );
        expect(
          await prisma.steeringMessage.findMany({ where: { botId }, select: { userId: true } }),
        ).toEqual([{ userId: other }]);
      });
    },
  );

  it.each([{}, { automatic: true }, { automatic: false }, { stop: false }, { stop: "true" }])(
    "leaves work running after an end without explicit Stop %j",
    async (fields) => {
      const call = await connect();
      const ended = new Promise<void>((resolve) => call.client.once("close", () => resolve()));
      call.client.send(JSON.stringify({ type: "end", ...fields }));
      await ended;
      expect(await call.status()).toBe("running");
    },
  );

  it("refuses a Reserved chat before creating an agent", async () => {
    const call = await connect(true);
    expect(call.rest).not.toHaveBeenCalled();
  });
});
