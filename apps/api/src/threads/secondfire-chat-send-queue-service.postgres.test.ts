import { randomUUID } from "node:crypto";
import type { Actor, ChatQueueSubmitInput, MessageBlock } from "@secondfire/contracts";
import {
  CHAT_MOVED_ERROR_CODE,
  CHAT_QUEUE_BUSY_ERROR_CODE,
  CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE,
  CHAT_QUEUE_GONE_ERROR_CODE,
  CHAT_QUEUE_INVALID_ERROR_CODE,
  QUESTION_WAITING_ERROR_CODE,
  THREAD_MESSAGE_TEXT_MAX_LENGTH,
} from "@secondfire/contracts";
import {
  ClientError,
  finalSend,
  MODEL_IMAGE_INPUT_ERROR,
  MODEL_IMAGE_INPUT_UNVERIFIED,
  pageReply,
} from "@secondfire/core";
import { deferred } from "@secondfire/core/test-async";
import type { PrismaClient } from "@secondfire/db";
import {
  asSystem,
  clearThread,
  createDb,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";
import type { ChatQueueDeps, ChatQueueSendInput } from "./secondfire-chat-send-queue-service.js";
import {
  changeChatQueue,
  drainChatQueue,
  readChatQueue,
  submitToChatQueue,
} from "./secondfire-chat-send-queue-service.js";
import { sendThreadMessage } from "./thread-dispatch.js";
import { sendAsUser } from "./thread-send.js";
import type { ThreadTarget } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("the chat send queue on the server (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let actor: Actor;
  let botTarget: Extract<ThreadTarget, { kind: "bot" }>;
  let chat: { threadId: string; botId: string };
  let sends: ChatQueueSendInput[];
  let deps: ChatQueueDeps;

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
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `queue-${randomUUID()}` }),
    );
    actor = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
    botTarget = {
      kind: "bot",
      botId: identity.botId,
      threadId: identity.threadId,
      bot: { computer: null },
    } as Extract<ThreadTarget, { kind: "bot" }>;
    chat = { threadId: identity.threadId, botId: identity.botId };
    sends = [];
    deps = {
      prisma,
      // The original send path: it stores the message and starts a turn.
      send: (who, input) => {
        sends.push(input);
        return runAsTenant(who, () =>
          sendThreadMessage(
            {
              prisma,
              sandbox: {} as never,
              events: { notify: vi.fn() } as never,
              jobs: { enqueue: vi.fn() } as never,
            },
            who,
            botTarget,
            { mentions: [], ...input },
          ),
        );
      },
      changed: vi.fn(async () => {}),
    };
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (!actor) return;
    await system.messagingIdentity.deleteMany({ where: { userId: actor.userId } });
    await system.organization.deleteMany({ where: { id: actor.spaceId } });
    await system.user.deleteMany({ where: { id: actor.userId } });
  });
  afterAll(async () => {
    await close?.();
  });

  const asPerson = <T>(fn: () => Promise<T>) => runAsTenant(actor, fn);
  const submit = (text: string, clientNonce = randomUUID()) =>
    asPerson(() => submitToChatQueue(deps, actor, chat, { botId: chat.botId, text, clientNonce }));
  const change = (action: Parameters<typeof changeChatQueue>[3]) =>
    asPerson(() => changeChatQueue(deps, actor, chat, action));
  const view = () => asPerson(() => readChatQueue(deps, actor, chat));
  const drain = () => asPerson(() => drainChatQueue(deps, actor, chat));
  const stored = async (threadId = chat.threadId) =>
    (
      await system.message.findMany({
        where: { threadId, role: "user" },
        orderBy: { seq: "asc" },
        select: { blocks: true },
      })
    ).map(({ blocks }) =>
      (blocks as MessageBlock[]).map((block) => ("text" in block ? block.text : "")).join(""),
    );
  async function queuedCards(text: string) {
    const result = await submit(text);
    if (!result.queued) throw new Error("expected a queued card");
    return result.queue.cards;
  }

  /** A turn of this bot, in the given state, as if the person had just written. */
  async function turn(status: string, threadId = chat.threadId) {
    return system.run.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId: chat.botId,
        threadId,
        prompt: "Working",
        status,
        trigger: "user",
      },
    });
  }
  /** Every working turn in the chat ends the given way, as the worker finishes it. */
  async function endTurns(
    status: "completed" | "failed" | "cancelled" = "completed",
    threadId = chat.threadId,
  ) {
    // The database's clock, which Resume and new messages use: a container's may run behind.
    const [clock] = await system.$queryRaw<{ now: Date }[]>`SELECT statement_timestamp() AS now`;
    await system.run.updateMany({
      where: { threadId, status: { in: ["queued", "leased", "running"] } },
      data: { status, completedAt: clock!.now },
    });
  }

  it("sends at once while the bot is idle, as the original", async () => {
    const result = await submit("Hello");

    expect(result.queued).toBe(false);
    expect(await stored()).toEqual(["Hello"]);
    expect((await view()).cards).toEqual([]);
  });

  it("queues while the bot works, then sends one card per turn, in order", async () => {
    await turn("running");
    await submit("First");
    await submit("Second");

    expect(await stored()).toEqual([]);
    expect((await view()).cards.map((card) => card.text)).toEqual(["First", "Second"]);

    await endTurns();
    expect(await drain()).toBe("busy");
    // The first card started a turn; the second waits for its end.
    expect(await stored()).toEqual(["First"]);
    expect((await view()).cards.map((card) => card.text)).toEqual(["Second"]);
    expect(await drain()).toBe("busy");
    expect(await stored()).toEqual(["First"]);

    await endTurns();
    expect(await drain()).toBe("empty");
    expect(await stored()).toEqual(["First", "Second"]);
  });

  it("keeps the queue on the server: a fresh read from any device sees the same cards", async () => {
    await turn("running");
    await submit("Visible everywhere");

    const again = await asPerson(() => readChatQueue({ prisma }, actor, chat));

    expect(again.cards.map((card) => card.text)).toEqual(["Visible everywhere"]);
    expect(again.busy).toBe(true);
  });

  it("stores a retried submit once, and two drains at once send the card once", async () => {
    await turn("running");
    const nonce = randomUUID();
    await submit("Once", nonce);
    await submit("Once", nonce);
    expect((await view()).cards).toHaveLength(1);

    await endTurns();
    await Promise.all([drain(), drain(), drain()]);

    expect(await stored()).toEqual(["Once"]);
    expect(sends.filter((input) => input.text === "Once")).toHaveLength(1);
  });

  it("sends nothing while the bot asks the person, and refuses Send now", async () => {
    await turn("running");
    const [card] = await queuedCards("Later");
    await endTurns();
    const asking = await turn("waiting_input");
    await createThreadMessage(system, {
      threadId: chat.threadId,
      botId: chat.botId,
      runId: asking.id,
      role: "bot",
      blocks: [{ kind: "ask", text: "Which city?", status: "pending", actions: [] }],
    });

    expect(await drain()).toBe("person");
    expect((await view()).asking).toBe(true);
    await expect(change({ action: "send-now", id: card!.id })).rejects.toMatchObject({
      code: QUESTION_WAITING_ERROR_CODE,
    });
    expect(await stored()).toEqual([]);
    expect((await view()).cards.map((queued) => queued.state)).toEqual(["waiting"]);
  });

  it("answers the question with a new message instead of queueing it", async () => {
    await turn("waiting_input");

    const result = await submit("Paris");

    expect(result.queued).toBe(false);
    expect(sends.at(-1)?.queued).toBeUndefined();
  });

  it.each([
    ["cancelled", "stopped"],
    ["failed", "failed"],
  ] as const)("pauses after a %s turn until Resume", async (ended, paused) => {
    await turn("running");
    await submit("After the stop");
    await endTurns(ended);

    expect(await drain()).toBe("person");
    expect((await view()).paused).toBe(paused);
    expect(await stored()).toEqual([]);

    const resumed = await change({ action: "resume" });

    expect(resumed.queue.paused).toBeNull();
    expect(await stored()).toEqual(["After the stop"]);
  });

  it("sends a new message at once while paused, and the queue goes on after its turn", async () => {
    await turn("running");
    await submit("Waiting card");
    await endTurns("cancelled");

    const fresh = await submit("New words");

    expect(fresh.queued).toBe(false);
    expect(await stored()).toEqual(["New words"]);
    expect((await view()).paused).toBeNull();
    await endTurns();
    await drain();
    expect(await stored()).toEqual(["New words", "Waiting card"]);
  });

  it("holds automatic sending at a card being edited, then sends the saved words", async () => {
    await turn("running");
    const [card] = await queuedCards("Draft");
    const { lease } = await change({ action: "edit-start", id: card!.id });
    expect((await view()).cards[0]!.editing).toBe(true);

    await endTurns();
    expect(await drain()).toBe("person");
    expect(await stored()).toEqual([]);

    await change({ action: "edit-save", id: card!.id, lease: lease!, text: "Final words" });
    expect(await stored()).toEqual(["Final words"]);
  });

  it("refuses a save from an edit another device took over", async () => {
    await turn("running");
    const [card] = await queuedCards("Draft");
    const first = await change({ action: "edit-start", id: card!.id });
    await change({ action: "edit-start", id: card!.id });

    await expect(
      change({ action: "edit-save", id: card!.id, lease: first.lease!, text: "Old device" }),
    ).rejects.toMatchObject({ code: CHAT_QUEUE_GONE_ERROR_CODE });
  });

  it("sends the cards in the order the person dragged them to", async () => {
    await turn("running");
    await submit("One");
    await submit("Two");
    const [one, , three] = await queuedCards("Three");

    await change({ action: "move", id: three!.id, before: one!.id });
    expect((await view()).cards.map((card) => card.text)).toEqual(["Three", "One", "Two"]);
    await change({ action: "move", id: three!.id, before: null });
    expect((await view()).cards.map((card) => card.text)).toEqual(["One", "Two", "Three"]);
    await change({ action: "move", id: three!.id, before: one!.id });

    await endTurns();
    await drain();
    expect(await stored()).toEqual(["Three"]);
  });

  it("sends Send now into the running turn, which takes it as steering", async () => {
    const running = await turn("running");
    const [card] = await queuedCards("Steer this");

    await change({ action: "send-now", id: card!.id });

    expect(await stored()).toEqual(["Steer this"]);
    expect(await system.steeringMessage.count({ where: { runId: running.id } })).toBe(1);
    expect((await view()).cards).toEqual([]);
  });

  it("joins every card into one message with Send all, only while idle", async () => {
    await turn("running");
    await submit("First part");
    const ids = (await queuedCards("Second part")).map((card) => card.id);
    await expect(change({ action: "send-all", ids })).rejects.toMatchObject({
      code: CHAT_QUEUE_BUSY_ERROR_CODE,
    });
    await endTurns("cancelled");

    await change({ action: "send-all", ids });

    expect(await stored()).toEqual(["First part\n\nSecond part"]);
    expect((await view()).cards).toEqual([]);
  });

  it("holds a refused card with the server's words, and sends pictures as files on request", async () => {
    await turn("running");
    await submit("Refused");
    const real = deps.send;
    deps.send = async () => {
      throw new ClientError("FORBIDDEN", "This chat no longer takes messages.");
    };
    await endTurns();
    expect(await drain()).toBe("person");
    expect((await view()).cards[0]).toMatchObject({
      state: "held",
      hold: { reason: "refused", message: "This chat no longer takes messages." },
    });

    deps.send = async () => {
      throw Object.assign(new Error("Pictures"), {
        status: 409,
        data: { reason: "model_image_input_unsupported" },
      });
    };
    const held = (await view()).cards[0]!;
    await change({ action: "send-now", id: held.id });
    expect((await view()).cards[0]).toMatchObject({ state: "held", hold: { reason: "picture" } });

    deps.send = real;
    await change({ action: "send-as-file", id: held.id });
    expect(sends.at(-1)).toMatchObject({ imageHandling: "file", text: "Refused" });
    expect((await view()).cards).toEqual([]);
  });

  it("says why a picture was held, and keeps its words to send again", async () => {
    await turn("running");
    await submit("What is this?");
    await endTurns();
    const real = deps.send;
    const refuse = (message: string) => async () => {
      throw Object.assign(new Error(message), {
        status: 409,
        data: { reason: "model_image_input_unsupported" },
      });
    };

    deps.send = refuse(MODEL_IMAGE_INPUT_UNVERIFIED);
    expect(await drain()).toBe("person");
    const held = (await view()).cards[0]!;
    expect(held).toMatchObject({ state: "held", text: "What is this?" });
    expect(held.hold).toEqual({ reason: "picture", message: MODEL_IMAGE_INPUT_UNVERIFIED });

    // A model known not to see needs no words of its own: the hold says it.
    deps.send = refuse(MODEL_IMAGE_INPUT_ERROR);
    await change({ action: "send-now", id: held.id });
    expect((await view()).cards[0]!.hold).toEqual({ reason: "picture" });

    deps.send = real;
    await change({ action: "send-now", id: held.id });
    expect(await stored()).toEqual(["What is this?"]);
    expect((await view()).cards).toEqual([]);
  });

  it("keeps a card's uploaded files with it", async () => {
    await turn("running");
    const file = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        botId: chat.botId,
        userId: actor.userId,
        name: "notes.pdf",
        mimeType: "application/pdf",
        size: 3,
        hash: "abc",
        storageKey: `test/${randomUUID()}`,
      },
    });
    await asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        botId: chat.botId,
        clientNonce: randomUUID(),
        artifactIds: [file.id],
      }),
    );

    expect((await view()).cards[0]!.files).toEqual([{ id: file.id, name: "notes.pdf" }]);
    deps.send = async (_who, input) => {
      sends.push(input);
      return { taskId: "", runId: "", seq: 1, runIds: [], personCallOnly: true };
    };
    await endTurns();
    await drain();
    expect(sends.at(-1)?.artifactIds).toEqual([file.id]);
  });

  it("deletes one card or clears them all", async () => {
    await turn("running");
    await submit("Keep");
    const [, drop] = await queuedCards("Drop");

    await change({ action: "delete", id: drop!.id });
    expect((await view()).cards.map((card) => card.text)).toEqual(["Keep"]);
    await change({ action: "clear" });
    expect((await view()).cards).toEqual([]);
  });

  it("shows a person only their own queue, and keeps them out of another's chat", async () => {
    await turn("running");
    await submit("Mine");
    const other = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "test", address: `queue-${randomUUID()}` }),
    );
    const stranger = { spaceId: other.spaceId, userId: other.userId } as Actor;
    try {
      const seen = await runAsTenant(
        stranger,
        () => prisma.$queryRaw<unknown[]>`SELECT id FROM secondfire_chat_send_queue`,
      );
      expect(seen).toEqual([]);
      // Neither in the stranger's own Space nor in the owner's: the row policy refuses both.
      for (const spaceId of [stranger.spaceId, actor.spaceId])
        await expect(
          runAsTenant(
            stranger,
            () => prisma.$executeRaw`
              INSERT INTO secondfire_chat_send_queue
                (id, space_id, thread_id, user_id, bot_id, client_nonce, position, body)
              VALUES (${randomUUID()}::uuid, ${spaceId}, ${chat.threadId}, ${stranger.userId},
                ${chat.botId}, 'n', 1, '{}')`,
          ),
        ).rejects.toThrow(/row-level security/);
      expect((await view()).cards.map((card) => card.text)).toEqual(["Mine"]);
    } finally {
      await system.messagingIdentity.deleteMany({ where: { userId: other.userId } });
      await system.organization.deleteMany({ where: { id: other.spaceId } });
      await system.user.deleteMany({ where: { id: other.userId } });
    }
  });

  it("refuses a send aimed at a chat the bot moved away from, idle or busy", async () => {
    const moved = { botId: chat.botId, text: "Private words", expectedThreadId: "th_other" };
    await expect(
      asPerson(() => submitToChatQueue(deps, actor, chat, { ...moved, clientNonce: randomUUID() })),
    ).rejects.toMatchObject({ code: CHAT_MOVED_ERROR_CODE });
    await turn("running");
    await expect(
      asPerson(() => submitToChatQueue(deps, actor, chat, { ...moved, clientNonce: randomUUID() })),
    ).rejects.toMatchObject({ code: CHAT_MOVED_ERROR_CODE });

    expect(sends).toEqual([]);
    expect((await view()).cards).toEqual([]);
    // The chat on screen still takes it.
    const shown = await asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        ...moved,
        expectedThreadId: chat.threadId,
        clientNonce: randomUUID(),
      }),
    );
    expect(shown.queued).toBe(true);
  });

  it("queues files up to the server's own limit per message, as a direct send does", async () => {
    await turn("running");
    const upload = (name: string) =>
      system.artifact.create({
        data: {
          spaceId: actor.spaceId,
          botId: chat.botId,
          userId: actor.userId,
          name,
          mimeType: "application/pdf",
          size: 3,
          hash: "abc",
          storageKey: `test/${randomUUID()}`,
        },
      });
    const files = [await upload("one.pdf"), await upload("two.pdf")];
    deps.maxAttachmentsPerMessage = 1;

    await expect(
      asPerson(() =>
        submitToChatQueue(deps, actor, chat, {
          botId: chat.botId,
          clientNonce: randomUUID(),
          artifactIds: files.map((file) => file.id),
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "At most 1 attachments per message",
    });
    expect((await view()).cards).toEqual([]);
  });

  it("queues only files this chat's own sends may carry", async () => {
    await turn("running");
    const elsewhere = await system.bot.create({
      data: { spaceId: actor.spaceId, userId: actor.userId, name: "Other", color: "primary" },
    });
    const file = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        botId: elsewhere.id,
        userId: actor.userId,
        name: "secret-plan.pdf",
        mimeType: "application/pdf",
        size: 3,
        hash: "abc",
        storageKey: `test/${randomUUID()}`,
      },
    });

    await expect(
      asPerson(() =>
        submitToChatQueue(deps, actor, chat, {
          botId: chat.botId,
          clientNonce: randomUUID(),
          artifactIds: [file.id],
        }),
      ),
    ).rejects.toMatchObject({ code: CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE });
    expect((await view()).cards).toEqual([]);
  });

  it("saves an emptied caption on a card with files, and refuses empty or too long words otherwise", async () => {
    await turn("running");
    const file = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        botId: chat.botId,
        userId: actor.userId,
        name: "photo.pdf",
        mimeType: "application/pdf",
        size: 3,
        hash: "abc",
        storageKey: `test/${randomUUID()}`,
      },
    });
    const withFile = await asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        botId: chat.botId,
        text: "A caption",
        clientNonce: randomUUID(),
        artifactIds: [file.id],
      }),
    );
    if (!withFile.queued) throw new Error("expected a queued card");
    const [fileCard] = withFile.queue.cards;
    const [, textCard] = await queuedCards("Words only");

    const first = await change({ action: "edit-start", id: fileCard!.id });
    await change({ action: "edit-save", id: fileCard!.id, lease: first.lease!, text: "" });
    expect((await view()).cards[0]).toMatchObject({ text: "", editing: false });

    const second = await change({ action: "edit-start", id: textCard!.id });
    for (const text of [" ", "x".repeat(THREAD_MESSAGE_TEXT_MAX_LENGTH + 1)])
      await expect(
        change({ action: "edit-save", id: textCard!.id, lease: second.lease!, text }),
      ).rejects.toMatchObject({ code: CHAT_QUEUE_INVALID_ERROR_CODE });
    expect((await view()).cards[1]).toMatchObject({ text: "Words only", editing: true });
  });

  it("sends the edited words even when the first words reached the chat before a crash", async () => {
    await turn("running");
    const nonce = randomUUID();
    await submit("First words", nonce);
    const [card] = (await view()).cards;
    // A send that stored the first words, then stopped before the card was removed.
    await deps.send(actor, {
      botId: chat.botId,
      text: "First words",
      clientNonce: nonce,
      expectedThreadId: chat.threadId,
      imageHandling: "confirm",
    });
    const { lease } = await change({ action: "edit-start", id: card!.id });
    await change({ action: "edit-save", id: card!.id, lease: lease!, text: "Better words" });

    await endTurns();
    await drain();

    expect(await stored()).toEqual(["First words", "Better words"]);
  });

  it("sends all only the cards on screen, none being edited, and keeps holds when it fails", async () => {
    await turn("running");
    await submit("First part");
    await submit("Second part");
    // Another device queued a card the person has not seen yet.
    const [first, second, unseen] = await queuedCards("Unseen");
    await endTurns("cancelled");

    await expect(
      change({ action: "send-all", ids: [first!.id, second!.id] }),
    ).rejects.toMatchObject({ code: CHAT_QUEUE_GONE_ERROR_CODE });
    await change({ action: "delete", id: unseen!.id });

    const { lease } = await change({ action: "edit-start", id: second!.id });
    await expect(
      change({ action: "send-all", ids: [first!.id, second!.id] }),
    ).rejects.toMatchObject({ code: CHAT_QUEUE_GONE_ERROR_CODE });
    await change({ action: "edit-cancel", id: second!.id, lease: lease! });
    expect(await stored()).toEqual([]);

    const real = deps.send;
    deps.send = async () => {
      throw Object.assign(new Error("Pictures"), {
        status: 409,
        data: { reason: "model_image_input_unsupported" },
      });
    };
    await change({ action: "send-now", id: first!.id });
    expect((await view()).cards[0]).toMatchObject({ state: "held", hold: { reason: "picture" } });
    deps.send = async () => {
      throw new ClientError("BAD_REQUEST", "Too long together.");
    };
    await expect(change({ action: "send-all", ids: [first!.id, second!.id] })).rejects.toThrow(
      "Too long together.",
    );
    expect((await view()).cards.map((card) => [card.state, card.hold?.reason])).toEqual([
      ["held", "picture"],
      ["waiting", undefined],
    ]);

    deps.send = real;
    await change({ action: "send-all", ids: [first!.id, second!.id] });
    expect(await stored()).toEqual(["First part\n\nSecond part"]);
  });

  it("keeps the pause when the new message that would clear it is refused", async () => {
    await turn("running");
    await submit("Waiting card");
    await endTurns("cancelled");
    const real = deps.send;
    deps.send = async () => {
      throw new ClientError("BAD_REQUEST", "The model cannot see pictures.");
    };

    await expect(submit("Refused words")).rejects.toThrow("The model cannot see pictures.");

    expect((await view()).paused).toBe("stopped");
    deps.send = real;
    expect(await drain()).toBe("person");
    expect(await stored()).toEqual([]);
  });

  it("refuses a change aimed at a chat the bot moved away from", async () => {
    await turn("running");
    await submit("Keep me");

    await expect(change({ action: "clear", expectedThreadId: "th_other" })).rejects.toMatchObject({
      code: CHAT_MOVED_ERROR_CODE,
    });
    expect((await view()).cards.map((card) => card.text)).toEqual(["Keep me"]);

    await change({ action: "clear", expectedThreadId: chat.threadId });
    expect((await view()).cards).toEqual([]);
  });

  it("writes nothing into a chat cleared after the card was claimed", async () => {
    await turn("running");
    await submit("Before the clear");
    const real = deps.send;
    // Another tab clears the chat between the claim and the send that stores the card.
    deps.send = async (who, input) => {
      await clearThread(prisma, {
        spaceId: actor.spaceId,
        threadId: chat.threadId,
        botId: chat.botId,
      });
      return real(who, input);
    };
    await endTurns();

    await drain();

    expect(await stored()).toEqual([]);
    expect((await view()).cards).toEqual([]);
  });

  it("never sends the cards again after Send all stored them and the server stopped", async () => {
    await turn("running");
    await submit("First part");
    const ids = (await queuedCards("Second part")).map((card) => card.id);
    await endTurns("cancelled");
    const real = deps.send;
    deps.send = async (who, input) => {
      await real(who, input);
      throw new Error("The server stopped before removing the cards");
    };
    await expect(change({ action: "send-all", ids })).rejects.toThrow("The server stopped");
    deps.send = real;
    // Two minutes later a claim left behind goes back to waiting.
    await system.$executeRaw`
      UPDATE secondfire_chat_send_queue SET sending_since = now() - interval '3 minutes'
      WHERE thread_id = ${chat.threadId} AND state = 'sending'`;

    await endTurns();
    await change({ action: "resume" });

    expect(await stored()).toEqual(["First part\n\nSecond part"]);
    expect((await view()).cards).toEqual([]);
  });

  it("keeps the server's refusal code with a held card, so clients can word it", async () => {
    await turn("running");
    await submit("Refused");
    deps.send = async () => {
      throw new ClientError("CONFLICT", "Some English words.", "SOME_REFUSAL");
    };
    await endTurns();
    await drain();

    expect((await view()).cards[0]?.hold).toEqual({
      reason: "refused",
      message: "Some English words.",
      code: "SOME_REFUSAL",
    });
  });

  /**
   * A group chat Johnny follows: a plain text send there takes Johnny's own path in
   * `sendAsUser`, as the queue's route does, and stores the message without starting a turn.
   */
  async function groupFollowedByJohnny() {
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_JOHNNY_ENABLED", "true");
    const group = await groupChat();
    await asPerson(
      () => prisma.$executeRaw`
        INSERT INTO secondfire_johnny_followed (space_id, thread_id)
        VALUES (${actor.spaceId}, ${group.target.threadId})`,
    );
    return group;
  }

  async function groupChat() {
    const peer = await system.bot.create({
      data: { spaceId: actor.spaceId, userId: actor.userId, name: "Beta", color: "primary" },
    });
    const group = await system.chatGroup.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        name: "Group",
        members: { create: [{ botId: chat.botId }, { botId: peer.id }] },
        thread: { create: { spaceId: actor.spaceId, userId: actor.userId } },
      },
      include: { thread: true },
    });
    const target = { threadId: group.thread!.id, groupId: group.id };
    const routed = {
      prisma,
      events: { notify: vi.fn(), publishSpaceChange: vi.fn() },
      env: { deploymentModelConfigured: true },
    } as unknown as RouterDeps;
    deps.send = (who, input) => {
      sends.push(input);
      return runAsTenant(who, () => sendAsUser(routed, who, input));
    };
    const cases = async () =>
      (
        await system.$queryRaw<{ count: bigint }[]>`
          SELECT count(*) FROM secondfire_johnny_cases WHERE thread_id = ${target.threadId}`
      )[0]!.count;
    return {
      target,
      cases,
      peer,
      submit: (text: string, mentions?: ChatQueueSubmitInput["mentions"]) =>
        asPerson(() =>
          submitToChatQueue(deps, actor, target, {
            groupId: group.id,
            text,
            ...(mentions ? { mentions } : {}),
            clientNonce: randomUUID(),
          }),
        ),
      change: (action: Parameters<typeof changeChatQueue>[3]) =>
        asPerson(() => changeChatQueue(deps, actor, target, action)),
      view: () => asPerson(() => readChatQueue(deps, actor, target)),
      drain: () => asPerson(() => drainChatQueue(deps, actor, target)),
    };
  }

  async function addColleague(name: string) {
    const colleague = await system.user.create({
      data: { id: randomUUID(), name, email: `${randomUUID()}@example.com` },
    });
    const { organizationId } = await system.space.findUniqueOrThrow({
      where: { id: actor.spaceId },
      select: { organizationId: true },
    });
    // The database adds a new member to the organization's own space.
    await system.member.create({
      data: {
        id: randomUUID(),
        organizationId,
        userId: colleague.id,
        role: "member",
        createdAt: new Date(),
      },
    });
    return colleague;
  }

  it("sends a group message that names only people at once, while a bot works", async () => {
    const group = await groupChat();
    const colleague = await addColleague("Giulia Prova");
    await turn("running", group.target.threadId);

    expect((await group.submit("@Giulia Prova can you check?")).queued).toBe(false);
    expect((await group.submit("@Giulia Prova and @Beta, please check")).queued).toBe(true);

    expect(await stored(group.target.threadId)).toEqual(["@Giulia Prova can you check?"]);
    expect(await system.run.count({ where: { threadId: group.target.threadId } })).toBe(1);

    // A person picked from the list is never read again as a bot with a longer name, or as everyone.
    await system.bot.update({ where: { id: group.peer.id }, data: { name: "Giulia Prova Bot" } });
    await system.bot.update({ where: { id: chat.botId }, data: { name: "Everyone Prova" } });
    const picked = [{ kind: "person" as const, id: colleague.id }];
    const sent = async (text: string, mentions?: typeof picked) =>
      (await group.submit(text, mentions)).queued === false;
    expect(await sent("@Giulia Prova Bot is down, can you check?", picked)).toBe(true);
    await system.user.update({ where: { id: colleague.id }, data: { name: "Everyone" } });
    expect(await sent("@Everyone Prova was fine yesterday", picked)).toBe(true);
    expect(await sent("@Everyone can you check?", picked)).toBe(true);
    expect(await system.run.count({ where: { threadId: group.target.threadId } })).toBe(1);
    expect(await sent("@Everyone can you check?")).toBe(false);
    await system.user.delete({ where: { id: colleague.id } });
  });

  it("pauses everyone's queue when a colleague's Pilot turn is stopped", async () => {
    const colleague = await addColleague("Giulia Prova");
    const working = async (pilot: boolean) => {
      const { id } = await turn("running");
      await system.run.update({ where: { id }, data: { userId: colleague.id } });
      if (pilot)
        await system.$executeRaw`
          INSERT INTO secondfire_pilot_runs (run_id, space_id, user_id, bot_id, computer_id, computer, boot)
          VALUES (${id}, ${actor.spaceId}, ${colleague.id}, ${chat.botId}, '', '{}', '')`;
    };
    await working(true);
    await submit("After Pilot");
    await endTurns("cancelled");
    expect(await drain()).toBe("person");
    expect((await view()).paused).toBe("stopped");
    expect(await stored()).toEqual([]);
    await change({ action: "resume" });
    expect(await stored()).toEqual(["After Pilot"]);
    await endTurns();
    // Any other turn a colleague stops leaves the person's own queue alone, as before.
    await working(false);
    await submit("After an ordinary turn");
    await endTurns("cancelled");
    await drain();
    expect(await stored()).toEqual(["After Pilot", "After an ordinary turn"]);
    await system.user.delete({ where: { id: colleague.id } });
  });

  /** The person's chat shared with the Space, where picking a teammate keeps the bot asleep. */
  async function sharedWithTeammate() {
    botTarget = {
      ...botTarget,
      bot: { ...botTarget.bot, access: "space", thread: { memberUserId: null } },
    } as typeof botTarget;
    const colleague = await addColleague("Giulia Prova");
    return [{ kind: "person" as const, id: colleague.id }];
  }
  const submitPicked = (text: string, mentions: ChatQueueSubmitInput["mentions"]) =>
    asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        botId: chat.botId,
        text,
        mentions,
        clientNonce: randomUUID(),
      }),
    );
  /** A card for a teammate as the previous release queued it, behind the turn. */
  const queuedBefore = (text: string, mentions: ChatQueueSubmitInput["mentions"], position = 0) =>
    system.$executeRaw`
      INSERT INTO secondfire_chat_send_queue
        (id, space_id, thread_id, user_id, bot_id, client_nonce, position, body)
      VALUES (${randomUUID()}::uuid, ${actor.spaceId}, ${chat.threadId}, ${actor.userId},
        ${chat.botId}, ${randomUUID()}, ${position}, ${JSON.stringify({ text, mentions })})`;
  const turns = () => system.run.count({ where: { threadId: chat.threadId } });

  it("sends a message only for a teammate at once in a shared chat with one bot", async () => {
    const picked = await sharedWithTeammate();
    await turn("running");

    expect((await submitPicked("@Giulia Prova guarda qui", picked)).queued).toBe(false);
    expect(await stored()).toEqual(["@Giulia Prova guarda qui"]);
    expect(await turns()).toBe(1);
    expect((await submit("Prepara il riepilogo")).queued).toBe(true);
  });

  it("lets an earlier card only for a teammate past a working turn, a question and a Stop", async () => {
    const picked = await sharedWithTeammate();
    await turn("running");
    await queuedBefore("@Giulia Prova prima", picked);
    expect(await drain()).toBe("empty");

    await endTurns();
    const asking = await turn("waiting_input");
    await createThreadMessage(system, {
      threadId: chat.threadId,
      botId: chat.botId,
      runId: asking.id,
      role: "bot",
      blocks: [{ kind: "ask", text: "Which city?", status: "pending", actions: [] }],
    });
    await queuedBefore("@Giulia Prova durante la domanda", picked);
    expect(await drain()).toBe("empty");
    await system.run.update({ where: { id: asking.id }, data: { status: "cancelled" } });

    await turn("running");
    await submit("Dopo lo Stop");
    await endTurns("cancelled");
    await queuedBefore("@Giulia Prova dopo lo Stop", picked);
    expect(await drain()).toBe("person");

    expect(await stored()).toEqual([
      "@Giulia Prova prima",
      "@Giulia Prova durante la domanda",
      "@Giulia Prova dopo lo Stop",
    ]);
    expect((await view()).cards.map((card) => card.text)).toEqual(["Dopo lo Stop"]);
  });

  it("never joins a card for a teammate into the bot's request with Send all", async () => {
    const picked = await sharedWithTeammate();
    await turn("running");
    await submit("Prepara il riepilogo");
    await queuedBefore("@Giulia Prova controlla questo", picked, 2);
    expect(await drain()).toBe("busy");
    await endTurns();
    const before = await turns();

    const ids = (await view()).cards.map((card) => card.id);
    await change({ action: "send-all", ids });

    // The card for the teammate goes on its own, first; the bot wakes for the rest.
    expect(await stored()).toEqual(["@Giulia Prova controlla questo", "Prepara il riepilogo"]);
    expect(await turns()).toBe(before + 1);
    expect((await view()).cards).toEqual([]);
  });

  it.each([
    { picked: "Giulia @Beta", now: "Giulia @Beta", placed: true },
    { picked: "Giulia @everyone", now: "Giulia @everyone", placed: true },
    { picked: "Everyone", now: "Anna", placed: true },
    { picked: "Giulia @Beta", now: "Giulia", placed: true },
    // With an open page the chat has no card of, the send starts with a link to it.
    { picked: "Everyone", now: "Anna", placed: true, page: { id: "p1", title: "Sales" } },
    { picked: "Giulia @Beta", now: "Giulia", placed: true, page: { id: "p1", title: "Sales" } },
    // An app that does not say where the picked name stands.
    { picked: "Giulia @Beta", now: "Giulia @Beta", placed: false },
    { picked: "Giulia @everyone", now: "Giulia @everyone", placed: false },
  ])(
    "never starts a bot for the picked name $picked, now $now, placed $placed, page $page.title",
    async (name) => {
      const group = await groupChat();
      const { threadId } = group.target;
      await system.bot.update({ where: { id: chat.botId }, data: { name: "Alfa" } });
      const colleague = await addColleague(name.picked);
      const rename = (to: string) =>
        system.user.update({ where: { id: colleague.id }, data: { name: to } });
      const send = (text: string) => {
        const start = text.indexOf(`@${name.picked}`);
        const ranges = [{ start, end: start + name.picked.length + 1 }];
        const person = { kind: "person" as const, id: colleague.id };
        const sent = finalSend(
          { trimmed: text, mentionPayload: [name.placed ? { ...person, ranges } : person] },
          (words) => pageReply(words, [], name.page ?? null),
        );
        return group.submit(sent.text, sent.mentions);
      };
      /** The bots started since the last call, whose turns then end. */
      const started = async () => {
        const runs = await system.run.findMany({
          where: { threadId, status: "queued" },
          select: { botId: true },
        });
        await endTurns("completed", threadId);
        return runs.map((run) => (run.botId === chat.botId ? "Alfa" : "Beta")).sort();
      };

      const edit = async (change: (text: string) => string) => {
        const { id, text } = (await group.view()).cards.at(-1)!;
        const { lease } = await group.change({ action: "edit-start", id });
        await group.change({ action: "edit-save", id, lease: lease!, text: change(text) });
      };

      // At once, while a bot works: nobody else is named.
      await turn("running", threadId);
      await rename(name.now);
      expect((await send(`@${name.picked} please check`)).queued).toBe(false);
      expect(await started()).toEqual([]);

      // From the queue, renamed and edited while it waits: only the bot outside the name starts.
      await turn("running", threadId);
      await rename(name.picked);
      const waiting = await send(`@Alfa ask @${name.picked} please`);
      expect(waiting.queued).toBe(true);
      await edit((text) => text.replace("@Alfa ask", "Hi @Alfa, ask").replace("please", "today"));
      await rename(name.now);
      await endTurns("completed", threadId);
      await group.drain();
      expect(await started()).toEqual(["Alfa"]);

      // Several cards sent as one message.
      await turn("running", threadId);
      await rename(name.picked);
      await group.submit("  @Alfa first ");
      await send(`@${name.picked} then @Alfa`);
      await edit((text) => `  ${text}`);
      await rename(name.now);
      await endTurns("completed", threadId);
      const ids = (await group.view()).cards.map((card) => card.id);
      await group.change({ action: "send-all", ids });
      expect(await started()).toEqual(["Alfa"]);

      // A mention of the other bot outside the name still counts.
      expect((await send(`@${name.picked.replace(" @Beta", "")} and @Beta`)).queued).toBe(false);
      expect(await started()).toEqual(["Beta"]);
      // So does one that stands where the picked name stood before the page's link.
      const apart = `@Beta controlla ora @${name.picked}`;
      expect((await send(apart)).queued).toBe(false);
      expect(await started()).toEqual(["Beta"]);
      await turn("running", threadId);
      expect((await send(apart)).queued).toBe(true);
      await endTurns("completed", threadId);
      await group.drain();
      expect(await started()).toEqual(["Beta"]);
      await system.user.delete({ where: { id: colleague.id } });
    },
  );

  it("writes nothing into a chat Johnny follows when it was cleared after the card was claimed", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    await group.submit("Before the clear");
    const real = deps.send;
    deps.send = async (who, input) => {
      await clearThread(prisma, { spaceId: actor.spaceId, botId: chat.botId, ...group.target });
      return real(who, input);
    };
    await endTurns("completed", group.target.threadId);

    await group.drain();

    expect(await stored(group.target.threadId)).toEqual([]);
    expect((await group.view()).cards).toEqual([]);
    expect(await group.cases()).toBe(0n);
  });

  it("never sends the cards again after Send all went through Johnny and the server stopped", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    await group.submit("First part");
    const second = await group.submit("Second part");
    if (!second.queued) throw new Error("expected a queued card");
    const ids = second.queue.cards.map((card) => card.id);
    await endTurns("cancelled", group.target.threadId);
    const real = deps.send;
    deps.send = async (who, input) => {
      await real(who, input);
      throw new Error("The server stopped before removing the cards");
    };
    await expect(group.change({ action: "send-all", ids })).rejects.toThrow("The server stopped");
    deps.send = real;
    await system.$executeRaw`
      UPDATE secondfire_chat_send_queue SET sending_since = now() - interval '3 minutes'
      WHERE thread_id = ${group.target.threadId} AND state = 'sending'`;

    await group.change({ action: "resume" });

    expect(await stored(group.target.threadId)).toEqual(["First part\n\nSecond part"]);
    expect((await group.view()).cards).toEqual([]);
    expect(await group.cases()).toBe(1n);
  });

  it("keeps a pause that a Stop makes while the new message that cleared it is still sending", async () => {
    await turn("running");
    await submit("Old card");
    await endTurns("cancelled");
    const real = deps.send;
    // The new message's turn is stopped before its send call returns.
    deps.send = async (who, input) => {
      const sent = await real(who, input);
      await system.$executeRaw`
        UPDATE runs SET status = 'cancelled', "completedAt" = now()
        WHERE "threadId" = ${chat.threadId} AND status IN ('queued', 'leased', 'running')`;
      return sent;
    };

    expect((await submit("New words")).queued).toBe(false);

    deps.send = real;
    expect((await view()).paused).toBe("stopped");
    expect(await drain()).toBe("person");
    expect(await stored()).toEqual(["New words"]);
  });

  it("clears a pause with a new message the person writes straight into that chat", async () => {
    await turn("running");
    await submit("Old card");
    await endTurns("cancelled");
    expect((await view()).paused).toBe("stopped");

    await deps.send(actor, {
      botId: chat.botId,
      text: "Go on",
      clientNonce: randomUUID(),
    } as never);

    expect((await view()).paused).toBeNull();
  });

  it("lets a stale claim take nothing from a card opened for editing since", async () => {
    await turn("running");
    const [card] = await queuedCards("Edit me");
    const real = deps.send;
    // The send stalls past the two minutes; the card goes back to waiting and an edit opens.
    deps.send = async (who, input) => {
      await system.$executeRaw`
        UPDATE secondfire_chat_send_queue SET sending_since = now() - interval '3 minutes'
        WHERE id = ${card!.id}::uuid`;
      await change({ action: "edit-start", id: card!.id });
      return real(who, input);
    };
    await endTurns();

    expect(await drain()).toBe("person");

    deps.send = real;
    expect(await stored()).toEqual([]);
    expect((await view()).cards).toMatchObject([{ id: card!.id, editing: true }]);
  });

  it("queues a new card while a send holds the chat and waits for a stale card", async () => {
    await turn("running");
    const [stale] = await queuedCards("Stale");
    await system.$executeRaw`
      UPDATE secondfire_chat_send_queue
      SET state = 'sending', sending_since = now() - interval '3 minutes', claim = gen_random_uuid()
      WHERE id = ${stale!.id}::uuid`;
    const locked = deferred();
    const blocked = (async () => {
      // A send's transaction: the chat's lock, then the stale card it removes.
      await system.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM threads WHERE id = ${chat.threadId} FOR UPDATE`;
          locked.resolve();
          await someoneWaitsOnALock();
          await tx.$executeRaw`DELETE FROM secondfire_chat_send_queue WHERE id = ${stale!.id}::uuid`;
        },
        { timeout: 20_000 },
      );
    })();
    await locked.promise;

    const result = await submit("New card");
    await blocked;

    expect(result.queued).toBe(true);
    expect((await view()).cards.map((card) => card.text)).toEqual(["New card"]);
  });

  it("holds a card whose file was deleted while it waited, with a code clients can word", async () => {
    await turn("running");
    const file = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        botId: chat.botId,
        userId: actor.userId,
        name: "notes.pdf",
        mimeType: "application/pdf",
        size: 3,
        hash: "abc",
        storageKey: `test/${randomUUID()}`,
      },
    });
    await asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        botId: chat.botId,
        text: "With a file",
        clientNonce: randomUUID(),
        artifactIds: [file.id],
      }),
    );
    await system.artifact.delete({ where: { id: file.id } });
    await endTurns();

    expect(await drain()).toBe("person");

    expect(await stored()).toEqual([]);
    expect((await view()).cards[0]).toMatchObject({
      state: "held",
      hold: { reason: "refused", code: CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE },
    });
  });

  /** Waits until another connection waits on a row or table lock. */
  async function someoneWaitsOnALock() {
    await vi.waitFor(
      async () => {
        const [row] = await system.$queryRaw<{ waiting: bigint }[]>`
          SELECT count(*) AS waiting FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND datname = current_database()`;
        expect(row!.waiting).toBeGreaterThan(0n);
      },
      { timeout: 10_000 },
    );
  }

  it("resumes while a new message holds the chat and writes its own resume", async () => {
    await turn("running");
    await submit("Paused card");
    await endTurns("cancelled");
    const locked = deferred();
    let resumeHeldItsRow: number | undefined;
    // A send's transaction: the chat's lock, then the Resume row its new message writes.
    const sending = system.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM threads WHERE id = ${chat.threadId} FOR UPDATE`;
        locked.resolve();
        // Only Resume waits on this send. Other sessions can read or write marks concurrently.
        const resumePid = await vi.waitFor(
          async () => {
            const waiters = await tx.$queryRaw<{ pid: number }[]>`
              SELECT pid FROM pg_locks
              WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
            expect(waiters).toHaveLength(1);
            return waiters[0]!.pid;
          },
          { timeout: 10_000 },
        );
        // Resume waits for the chat before it writes its row: a cycle would need it the other way.
        const [row] = await tx.$queryRaw<{ held: bigint }[]>`
          SELECT count(*) AS held FROM pg_locks
          WHERE relation = 'secondfire_chat_send_queue_marks'::regclass AND pid = ${resumePid}`;
        resumeHeldItsRow = Number(row!.held);
        await tx.$executeRaw`
          INSERT INTO secondfire_chat_send_queue_marks (thread_id, user_id, space_id)
          VALUES (${chat.threadId}, ${actor.userId}, ${actor.spaceId})
          ON CONFLICT (thread_id, user_id) DO UPDATE SET resumed_at = statement_timestamp()`;
      },
      { timeout: 20_000 },
    );
    await locked.promise;

    await change({ action: "resume" });
    await sending;

    expect(resumeHeldItsRow).toBe(0);
    // Resume went through, and the queue sent its card.
    expect(await stored()).toEqual(["Paused card"]);
  });

  it("stores a message on Johnny's path again when PostgreSQL stops it to break a lock cycle", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    const queued = await group.submit("Through the cycle");
    if (!queued.queued) throw new Error("expected a queued card");
    const card = queued.queue.cards[0]!;
    const real = deps.send;
    let other: Promise<unknown> = Promise.resolve();
    // Another transaction holds the card's row, then waits for the chat Johnny's send holds.
    deps.send = async (who, input) => {
      const locked = deferred();
      other = system.$transaction(
        async (tx) => {
          await tx.$executeRaw`
            UPDATE secondfire_chat_send_queue SET position = position WHERE id = ${card.id}::uuid`;
          locked.resolve();
          await someoneWaitsOnALock();
          await tx.$queryRaw`SELECT id FROM threads WHERE id = ${group.target.threadId} FOR KEY SHARE`;
        },
        { timeout: 20_000 },
      );
      await locked.promise;
      return real(who, input);
    };
    await endTurns("completed", group.target.threadId);

    await group.drain();
    await other;

    deps.send = real;
    expect(await stored(group.target.threadId)).toEqual(["Through the cycle"]);
    expect((await group.view()).cards).toEqual([]);
  });

  it("lets the queue go on after a new message that starts no turn clears its pause", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    await group.submit("Old card");
    await endTurns("cancelled", group.target.threadId);
    vi.mocked(deps.changed!).mockClear();

    const result = await group.submit("New words");

    expect(result.queued).toBe(false);
    expect(await stored(group.target.threadId)).toEqual(["New words", "Old card"]);
    expect((await group.view()).cards).toEqual([]);
    expect(deps.changed).toHaveBeenCalled();
  });

  /** Holds the chat's lock for longer than Prisma's default transaction limit of 5 s. */
  function holdTheChat(threadId: string) {
    const locked = deferred();
    const done = system.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM threads WHERE id = ${threadId} FOR UPDATE`;
        locked.resolve();
        await someoneWaitsOnALock();
        await new Promise((resolve) => setTimeout(resolve, 6_000));
      },
      { timeout: 20_000 },
    );
    return { locked: locked.promise, done };
  }

  it("resumes when the chat stays locked longer than a default transaction allows", async () => {
    await turn("running");
    await submit("Paused card");
    await endTurns("cancelled");
    const held = holdTheChat(chat.threadId);
    await held.locked;

    const resumed = await change({ action: "resume" });
    await held.done;

    expect(resumed.queue.paused).toBeNull();
    expect(await stored()).toEqual(["Paused card"]);
  }, 20_000);

  it("answers a stored send even when the chat stays locked after it for long", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    await group.submit("Old card");
    await endTurns("cancelled", group.target.threadId);
    const real = deps.send;
    let held: ReturnType<typeof holdTheChat> | undefined;
    deps.send = async (who, input) => {
      const sent = await real(who, input);
      if (!held) {
        held = holdTheChat(group.target.threadId);
        await held.locked;
      }
      return sent;
    };

    const result = await group.submit("New words").finally(() => {
      deps.send = real;
    });
    await held?.done;

    expect(result.queued).toBe(false);
    expect(await stored(group.target.threadId)).toEqual(["New words", "Old card"]);
  }, 20_000);

  it("answers a stored send when the queue's work after it fails", async () => {
    const group = await groupFollowedByJohnny();
    await turn("running", group.target.threadId);
    await group.submit("Old card");
    await endTurns("cancelled", group.target.threadId);
    vi.mocked(deps.changed!).mockRejectedValueOnce(new Error("signal lost"));

    const result = await group.submit("New words");

    expect(result.queued).toBe(false);
    expect(await stored(group.target.threadId)).toEqual(["New words"]);
    // The card waits for the next trigger.
    expect((await group.view()).cards.map((card) => card.text)).toEqual(["Old card"]);
  });

  it("holds a card whose file was deleted after it was claimed, with a code clients can word", async () => {
    await turn("running");
    const file = await system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        botId: chat.botId,
        userId: actor.userId,
        name: "notes.pdf",
        mimeType: "application/pdf",
        size: 3,
        hash: "abc",
        storageKey: `test/${randomUUID()}`,
      },
    });
    await asPerson(() =>
      submitToChatQueue(deps, actor, chat, {
        botId: chat.botId,
        text: "With a file",
        clientNonce: randomUUID(),
        artifactIds: [file.id],
      }),
    );
    const real = deps.send;
    // The file goes between the queue's own checks and the send, which the route answers as
    // `threads.send` does.
    deps.send = async (who, input) => {
      await system.artifact.delete({ where: { id: file.id } });
      return real(who, input).catch((error: unknown) => {
        handleRpcError(error, ["threads", "send"]);
        throw error;
      });
    };
    await endTurns();

    expect(await drain()).toBe("person");

    deps.send = real;
    expect((await view()).cards[0]).toMatchObject({
      state: "held",
      hold: { reason: "refused", code: CHAT_QUEUE_FILE_UNAVAILABLE_ERROR_CODE },
    });
  });

  it("clears the queue with the chat", async () => {
    await turn("running");
    await submit("Before the clear");

    const published: Array<[string, string]> = [];
    const realtime = {
      publish: async (topic: string, payload: string) => void published.push([topic, payload]),
    } as unknown as Parameters<typeof clearThread>[2];

    await asPerson(() =>
      clearThread(
        prisma,
        { spaceId: actor.spaceId, threadId: chat.threadId, botId: chat.botId },
        realtime,
      ),
    );

    expect((await view()).cards).toEqual([]);
    // The sender's other tabs and devices re-read their queue, now empty.
    await vi.waitFor(() =>
      expect(published).toContainEqual([`space-changes:preferences:${actor.userId}`, "chatQueue"]),
    );
  });
});
