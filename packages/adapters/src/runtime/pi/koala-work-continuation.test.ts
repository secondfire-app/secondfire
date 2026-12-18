import { createLogger, createTestSink, installLogger } from "@rakazo/logging";
import { expect, it, vi } from "vitest";
import {
  createRunWorkContinuation,
  createWorkContinuation,
  notedWorkTool,
} from "./koala-work-continuation.js";

function openWork(
  extra: Partial<Parameters<typeof createWorkContinuation>[0]> = {},
): ReturnType<typeof createWorkContinuation> {
  return createWorkContinuation({
    trigger: "user",
    guest: false,
    threadId: "thread-1",
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
    loadItems: async () => [],
    ...extra,
  });
}

it("restarts a promise three times and then stops", async () => {
  const continueOpenWork = openWork();
  const turn = {
    text: "Ora procedo da solo.",
    toolNames: [],
    aborted: false,
    pausePending: false,
  };
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toContain("The work is still open");
  expect(await continueOpenWork(turn)).toBeNull();
});

it("still catches a promise when the scratchpad cannot be read", async () => {
  const continueOpenWork = openWork({
    loadItems: async () => {
      throw new Error("no table");
    },
  });
  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(
    await continueOpenWork({
      text: "Ci vorranno alcuni minuti.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("The work is still open");
});

it("asks the bot to mark that it is waiting after it already wrote to another bot", async () => {
  const continueOpenWork = openWork({
    loadItems: async () => [
      { status: "open", notes: "work-continuity: phase=in_progress\nInvoice" },
    ],
  });
  expect(
    await continueOpenWork({
      text: "Ho scritto a Accounting.",
      toolNames: [notedWorkTool("use_tool", { name: "message_bot" })],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("Do not send another message");
});

it("records one spent step when it schedules another, and stays quiet on NO_RESPONSE", async () => {
  const seen: string[] = [];
  const continueOpenWork = openWork({
    loadItems: async () => [
      { id: "item-1", status: "open", notes: "work-continuity: phase=in_progress\nInvoice" },
    ],
    noteSpent: async (items) => {
      seen.push(items.map((item) => item.id ?? "").join(","));
    },
  });
  expect(
    await continueOpenWork({
      text: "NO_RESPONSE",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(seen).toEqual([]);
  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toContain("The work is still open");
  expect(seen).toEqual(["item-1"]);
});

it("emits a privacy-safe structured cap signal and calls noteStopped when a cap stops work", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const stopped: Array<{ ids: string[]; reason: string }> = [];
  const continueOpenWork = openWork({
    runId: "run-9",
    botId: "bot-9",
    loadItems: async () => [
      {
        id: "item-9",
        status: "open",
        notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nSecret body',
      },
    ],
    noteStopped: async (items, stopReason) => {
      stopped.push({ ids: items.map((item) => item.id ?? ""), reason: stopReason });
    },
  });

  expect(
    await continueOpenWork({
      text: "Secret reply text",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(stopped).toEqual([{ ids: ["item-9"], reason: "item_cap" }]);
  const capEvent = sink.events.find((event) => event.message === "work_continuity.cap_reached");
  expect(capEvent).toMatchObject({
    level: "warn",
    "work_continuity.stop_reason": "item_cap",
    "work_continuity.trigger": "user",
    "work_continuity.continuations": 0,
    "work_continuity.max_per_run": 3,
    "work_continuity.spent_max": 9,
    "work_continuity.max_per_item": 9,
    "work_continuity.open_item_count": 1,
    "thread.id": "thread-1",
    "run.id": "run-9",
    "bot.id": "bot-9",
  });
  const serialized = JSON.stringify(capEvent);
  expect(serialized).not.toContain("Secret body");
  expect(serialized).not.toContain("Secret reply text");
});

function createScopedStore(initial: {
  id: string;
  spaceId: string;
  botId: string;
  memberUserId: string | null;
  status: string;
  notes: string;
  updatedAt: Date;
}) {
  const row = { ...initial };
  const whereHistory: Array<Record<string, unknown>> = [];
  const published: Array<{ spaceId: string; kind: string }> = [];
  let onBeforeWrite: (() => void) | undefined;
  const prisma = {
    scratchpadItem: {
      findMany: vi.fn(async () =>
        ["open", "parked"].includes(row.status)
          ? [{ id: row.id, status: row.status, notes: row.notes, updatedAt: row.updatedAt }]
          : [],
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            id: string;
            spaceId: string;
            botId: string;
            memberUserId: string | null;
            status: string;
            notes: string;
            updatedAt?: Date;
          };
          data: { notes: string };
        }) => {
          whereHistory.push({ ...where });
          onBeforeWrite?.();
          onBeforeWrite = undefined;
          const matched =
            row.id === where.id &&
            row.spaceId === where.spaceId &&
            row.botId === where.botId &&
            row.memberUserId === where.memberUserId &&
            row.status === where.status &&
            row.notes === where.notes &&
            (where.updatedAt === undefined ||
              row.updatedAt.getTime() === where.updatedAt.getTime());
          if (!matched) return { count: 0 };
          row.notes = data.notes;
          row.updatedAt = new Date(row.updatedAt.getTime() + 1);
          return { count: 1 };
        },
      ),
    },
  };
  const events = {
    publishSpaceChange: vi.fn(async (spaceId: string, kind: string) => {
      published.push({ spaceId, kind });
    }),
  };
  return {
    row,
    whereHistory,
    published,
    prisma,
    events,
    beforeNextWrite(fn: () => void) {
      onBeforeWrite = fn;
    },
  };
}

it("does not overwrite a concurrently changed note or emit pause signals on noteStopped conflict", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const t0 = new Date("2026-12-18T10:00:00.000Z");
  const store = createScopedStore({
    id: "pad-1",
    spaceId: "space-1",
    botId: "bot-1",
    memberUserId: "member-1",
    status: "open",
    notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nPrivate body',
    updatedAt: t0,
  });
  const continueOpenWork = createRunWorkContinuation({
    prisma: store.prisma,
    events: store.events,
    spaceId: "space-1",
    botId: "bot-1",
    runId: "run-1",
    threadId: "thread-1",
    memberUserId: "member-1",
    trigger: "user",
    guest: false,
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
  });

  // Simulate another writer completing the note between loadItems and updateMany.
  store.beforeNextWrite(() => {
    store.row.status = "done";
    store.row.notes = 'work-continuity: phase=done thread="thread-1" spent=9\nCompleted by peer';
    store.row.updatedAt = new Date(t0.getTime() + 500);
  });

  expect(
    await continueOpenWork({
      text: "Private reply",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();

  expect(store.whereHistory).toEqual([
    {
      id: "pad-1",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: "member-1",
      status: "open",
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nPrivate body',
      updatedAt: t0,
    },
  ]);
  expect(store.row.status).toBe("done");
  expect(store.row.notes).toBe(
    'work-continuity: phase=done thread="thread-1" spent=9\nCompleted by peer',
  );
  expect(store.published).toEqual([]);
  const conflict = sink.events.find((event) => event.message === "work_continuity.stop_conflict");
  expect(conflict).toMatchObject({
    level: "warn",
    "work_continuity.stop_reason": "item_cap",
    "work_continuity.attempted": 1,
    "work_continuity.updated": 0,
    "thread.id": "thread-1",
    "run.id": "run-1",
    "bot.id": "bot-1",
  });
  expect(JSON.stringify(conflict)).not.toContain("Private body");
  expect(JSON.stringify(conflict)).not.toContain("Private reply");
  expect(sink.events.filter((event) => event.message === "work_continuity.cap_reached")).toEqual(
    [],
  );
});

it("does not wake, count, or signal when noteSpent conflicts with a concurrent change", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const t0 = new Date("2026-12-18T10:00:00.000Z");
  const store = createScopedStore({
    id: "pad-2",
    spaceId: "space-1",
    botId: "bot-1",
    memberUserId: null,
    status: "open",
    notes: 'work-continuity: phase=in_progress thread="thread-1" spent=1\nSecret note',
    updatedAt: t0,
  });
  const continueOpenWork = createRunWorkContinuation({
    prisma: store.prisma,
    events: store.events,
    spaceId: "space-1",
    botId: "bot-1",
    runId: "run-2",
    threadId: "thread-1",
    memberUserId: null,
    trigger: "user",
    guest: false,
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
  });

  // Simulate a concurrent transition to waiting_bot between read and conditional write.
  store.beforeNextWrite(() => {
    store.row.status = "parked";
    store.row.notes =
      'work-continuity: phase=waiting_bot peer="Accounting" thread="thread-1" spent=1\nSecret note';
    store.row.updatedAt = new Date(t0.getTime() + 100);
  });

  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();

  expect(store.row.status).toBe("parked");
  expect(store.row.notes).toContain('phase=waiting_bot peer="Accounting"');
  expect(store.published).toEqual([]);
  const conflict = sink.events.find((event) => event.message === "work_continuity.spent_conflict");
  expect(conflict).toMatchObject({
    level: "warn",
    "work_continuity.continuations": 0,
    "work_continuity.attempted": 1,
    "work_continuity.updated": 0,
    "thread.id": "thread-1",
    "run.id": "run-2",
    "bot.id": "bot-1",
  });
  expect(JSON.stringify(conflict)).not.toContain("Secret note");

  // Reopen the item and confirm the failed conditional write did not consume any per-run restart.
  store.row.status = "open";
  store.row.notes = 'work-continuity: phase=in_progress thread="thread-1" spent=1\nSecret note';
  store.row.updatedAt = new Date(t0.getTime() + 200);
  for (let step = 0; step < 3; step += 1) {
    expect(
      await continueOpenWork({
        text: "Done.",
        toolNames: [],
        aborted: false,
        pausePending: false,
      }),
    ).toContain("The work is still open");
  }
  expect(
    await continueOpenWork({
      text: "Done.",
      toolNames: [],
      aborted: false,
      pausePending: false,
    }),
  ).toBeNull();
  expect(store.row.notes).toContain('phase=in_progress thread="thread-1" spent=4 stop=run_cap');
});
