import { randomUUID } from "node:crypto";
import type { Actor } from "@secondfire/contracts";
import { callClientNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  appendEventInTransaction,
  atCallPlaces,
  callPlaceFields,
  createDb,
  createRepos,
  createThreadMessageInTransaction,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { threadSnapshot } from "./thread-snapshot.js";
import { resolveThreadTarget } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("lines a call wrote late, for a chat read again (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let actor: Actor;
  const address = `late-lines-${randomUUID()}`;

  beforeAll(async () => {
    // Sealed content columns, as a deployment stores them.
    db = createDb(databaseUrl!, { encryptContent: true });
    prisma = db.prisma;
    const { userId, spaceId } = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address }),
    );
    actor = { userId, spaceId, email: "late@example.test", isDeploymentOwner: false };
  });

  afterAll(async () => {
    const { userId, spaceId } = actor ?? {};
    await runAsSystem("test fixture", async () => {
      if (!userId) return;
      await prisma.messagingIdentity.deleteMany({ where: { provider: "test", address } });
      await prisma.organization.deleteMany({ where: { id: spaceId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    });
    await prisma.$disconnect();
    await db.pool.end();
  });

  /** A chat, its messages by number, and what a client gets that has the events up to `since`. */
  async function chat() {
    const input = { name: "Ada", description: "", instructions: "", notifyOnFinish: true };
    const { id: botId } = await runAsTenant(actor, () =>
      createRepos(prisma).createBot(actor, input),
    );
    const target = await runAsTenant(actor, () => resolveThreadTarget(prisma, actor, { botId }));
    const { threadId } = target;
    const { userId, spaceId } = actor;
    const callId = randomUUID();
    const listener = { threadId, callId, userId, heard: new Set<string>() };
    /** With a `place`, the words of a call that began there; else a typed message. */
    const write = (text: string, place?: number) => {
      const clientNonce = place === undefined ? undefined : callClientNonce(callId);
      const blocks = [{ kind: "text" as const, text }];
      const save = () =>
        prisma.$transaction(async (tx) => {
          const message = await createThreadMessageInTransaction(tx, {
            ...{ threadId, role: "user", authorUserId: userId, blocks, clientNonce },
          });
          const { seq } = await appendEventInTransaction(tx, {
            ...{ spaceId, threadId, botId, type: "thread.message.created" },
            payload: { messageId: message.id, role: "user", blocks, ...callPlaceFields(message) },
          });
          return seq;
        });
      const rows = clientNonce ? [{ text, place, clientNonce }] : [];
      return runAsTenant(actor, () => atCallPlaces(listener, rows, save));
    };
    /** The place of words that begin now. */
    const reserve = () =>
      runAsTenant(actor, async () => {
        const data = { nextMessageSeq: { increment: 1 } };
        return (await prisma.thread.update({ where: { id: threadId }, data })).nextMessageSeq - 1;
      });
    const read = (since?: number | null) =>
      runAsTenant(actor, () => threadSnapshot({ prisma }, target, userId, since));
    return { write, reserve, read };
  }

  it("lists those that a client lacks and its page leaves out", async () => {
    const { write, reserve, read } = await chat();
    const place = await reserve();
    let before = -1;
    for (let count = 0; count < 45; count += 1) before = await write(`Typed ${count}`);
    const written = await write("Said first", place);
    // The client missed that event and gets the newest page, which starts far below it.
    const missed = await read(before);
    expect(missed.olderCursor).toBeGreaterThan(place);
    expect(missed.placed).toEqual([
      expect.objectContaining({
        seq: place,
        role: "user",
        blocks: [{ kind: "text", text: "Said first" }],
      }),
    ]);
    // So does one that has nothing yet and reads an old page at the same time.
    expect((await read(null)).placed).toEqual(missed.placed);
    // One that has the event needs nothing, and older apps do not ask.
    expect((await read(written)).placed).toBeUndefined();
    expect((await read()).placed).toBeUndefined();
  });

  it("does not list lines that the page has, or typed messages", async () => {
    const { write, reserve, read } = await chat();
    const first = await write("Typed");
    const place = await reserve();
    await write("Typed after");
    await write("Said before", place);
    const { placed, messages } = await read(first);
    expect(placed).toBeUndefined();
    expect(messages.map(({ seq }) => seq)).toEqual([place - 1, place, place + 1]);
  });

  it("asks the database as often in a chat without calls", async () => {
    const { write, read } = await chat();
    let last = -1;
    for (let count = 0; count < 45; count += 1) last = await write(`Typed ${count}`);
    const asked = async (since?: number) => {
      const client = await db.pool.connect();
      const query = vi.spyOn(Object.getPrototypeOf(client), "query");
      client.release();
      const snapshot = await read(since);
      const count = query.mock.calls.length;
      query.mockRestore();
      return { count, snapshot };
    };
    await read();
    const [old, now] = [await asked(), await asked(last - 3)];
    expect(old.count).toBeGreaterThan(0);
    expect(now.count).toBe(old.count);
    expect(now.snapshot).toEqual(old.snapshot);
  });
});
