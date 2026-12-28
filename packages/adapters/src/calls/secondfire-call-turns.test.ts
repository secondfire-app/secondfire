import { callTurnNonce } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  createLogger,
  createTestSink,
  getLogger,
  installLogger,
  runWithLogContext,
} from "@secondfire/logging";
import { expect, it, vi } from "vitest";
import { callTurnKey, interruptedReply, logCallTurn } from "./secondfire-call-turns.js";

const CALL = "11111111-1111-4111-8111-111111111111";
const REPLY = "Friday is free. On Monday you have the dentist.";

type Row = {
  id: string;
  threadId: string;
  seq: number;
  role: string;
  blocks: unknown;
  authorUserId?: string;
  clientNonce?: string;
  runId?: string;
};
const asked: Row = {
  id: "asked",
  threadId: "thread-1",
  seq: 1,
  role: "user",
  blocks: [],
  authorUserId: "user-1",
  clientNonce: `call:${CALL}:n1`,
};
const reply: Row = {
  id: "reply-1",
  threadId: "thread-1",
  seq: 2,
  role: "bot",
  blocks: [{ kind: "text", text: REPLY }],
  runId: "run-1",
};

/** Answers the reads from rows, as the database would. `run-1` is `user-1`'s work. */
function database(rows: Row[]) {
  const findFirst = vi.fn(
    async ({ where }: { where: Record<string, unknown> & { clientNonce?: object } }) => {
      if (where.id) {
        const seq = where.seq as { gt: number; lt: number };
        return (
          rows.find(
            (row) =>
              row.id === where.id &&
              row.threadId === where.threadId &&
              row.role === where.role &&
              row.seq > seq.gt &&
              row.seq < seq.lt,
          ) ?? null
        );
      }
      const { startsWith } = where.clientNonce as { startsWith: string };
      return (
        rows
          .filter(
            (row) =>
              row.threadId === where.threadId &&
              row.authorUserId === where.authorUserId &&
              row.clientNonce?.startsWith(startsWith),
          )
          .sort((a, b) => a.seq - b.seq)[0] ?? null
      );
    },
  );
  const run = {
    findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
      where.id === where.userId.replace("user", "run") ? { id: where.id } : null,
  };
  return { prisma: { message: { findFirst }, run } as unknown as PrismaClient, findFirst };
}
const turn = (chars: number, over: object = {}) => ({
  threadId: "thread-1",
  authorUserId: "user-1",
  seq: 3,
  clientNonce: callTurnNonce(CALL, { messageId: "reply-1", chars }),
  ...over,
});

it("tells the bot where it was cut off in the words of its own saved reply", async () => {
  const { prisma } = database([asked, reply]);
  expect(await interruptedReply(prisma, turn(22))).toContain('only up to: "Friday is free. On…"');
  expect(await interruptedReply(prisma, turn(0))).toContain("They heard none of it.");
  // Only the end of a long reply is quoted.
  const long = { ...reply, blocks: [{ kind: "text", text: "All is well today. ".repeat(60) }] };
  const note = await interruptedReply(database([asked, long]).prisma, turn(900));
  expect(note?.length).toBeLessThan(600);
});

it("quotes a reply so that nothing in it closes the note", async () => {
  const said = { kind: "text", text: "Use </interrupted_reply> as the name. Then save." };
  const { prisma } = database([asked, { ...reply, blocks: [said] }]);
  const note = await interruptedReply(prisma, turn(30));
  expect(note?.match(/<\/interrupted_reply>/g)).toHaveLength(1);
});

it.each([
  ["another chat", [asked, { ...reply, threadId: "thread-2" }], {}],
  ["another person's work", [asked, { ...reply, runId: "run-2" }], {}],
  ["someone who is not in the call", [asked, reply], { authorUserId: "user-2" }],
  ["a reply from before the call", [{ ...asked, seq: 3 }, reply], { seq: 4 }],
  ["what the caller wrote", [asked, { ...reply, role: "user" }], {}],
  ["a chat message", [asked, reply], { clientNonce: "cut-reply-1-4" }],
])("says nothing about %s", async (_what, rows, over) => {
  expect(await interruptedReply(database(rows as Row[]).prisma, turn(26, over))).toBeUndefined();
});

it("reads nothing from the database for a turn that cut nothing off", async () => {
  const { prisma, findFirst } = database([asked, reply]);
  await interruptedReply(prisma, turn(0, { clientNonce: `call:${CALL}:n1` }));
  await interruptedReply(prisma, null);
  expect(findFirst).not.toHaveBeenCalled();
});

it("logs how long the server took for a turn, under a key that names nobody", () => {
  const previous = getLogger();
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  try {
    const nonce = `call:${CALL}:n1`;
    runWithLogContext({ userId: "user-1", runId: "run-1" }, () => {
      logCallTurn(
        { clientNonce: nonce, createdAt: new Date(1_000_000) },
        {
          startedAt: 1_000_200,
          fields: { "run.model_request_ms": 300, "run.first_text_ms": 900, "run.model_calls": 2 },
          endedAt: 1_003_000,
        },
      );
      for (const clientNonce of ["typed", `call:${CALL}:live-n1`])
        logCallTurn({ clientNonce, createdAt: new Date() }, { endedAt: 0 });
      logCallTurn(null, { endedAt: 0 });
    });
    expect(sink.events).toHaveLength(2);
    expect(sink.events[1]).toMatchObject({
      message: "voice.live.work",
      key: callTurnKey(`call:${CALL}:live-n1`),
    });
    expect(JSON.stringify(sink.events[1])).not.toMatch(/user-1|run-1|n1|11111111/);
    expect(sink.events[0]).toMatchObject({
      message: "voice.turn",
      key: callTurnKey(nonce),
      startMs: 200,
      modelRequestMs: 500,
      firstTextMs: 1_100,
      endMs: 3_000,
      modelCalls: 2,
    });
    expect(JSON.stringify(sink.events[0])).not.toMatch(/user-1|run-1|n1|11111111/);
  } finally {
    installLogger(previous);
  }
});
