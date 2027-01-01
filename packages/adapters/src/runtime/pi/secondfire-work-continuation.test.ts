import { createLogger, createTestSink, installLogger } from "@secondfire/logging";
import { expect, it, vi } from "vitest";
import {
  createRunWorkContinuation,
  createWorkContinuation,
  notedWorkTool,
} from "./secondfire-work-continuation.js";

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
  const updateMany = vi.fn(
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
        (where.updatedAt === undefined || row.updatedAt.getTime() === where.updatedAt.getTime());
      if (!matched) return { count: 0 };
      row.notes = data.notes;
      row.updatedAt = new Date(row.updatedAt.getTime() + 1);
      return { count: 1 };
    },
  );
  const prisma = {
    scratchpadItem: {
      findMany: vi.fn(async () =>
        ["open", "parked"].includes(row.status)
          ? [{ id: row.id, status: row.status, notes: row.notes, updatedAt: row.updatedAt }]
          : [],
      ),
      updateMany,
    },
    async $transaction<T>(
      work: (tx: { scratchpadItem: { updateMany: typeof updateMany } }) => Promise<T>,
    ): Promise<T> {
      const snapshot = { ...row };
      try {
        return await work({ scratchpadItem: { updateMany } });
      } catch (error) {
        Object.assign(row, snapshot);
        throw error;
      }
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

it("aborts without cap_reached or restart when noteStopped or noteSpent throws, keeping items recoverable", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const t0 = new Date("2026-12-18T10:00:00.000Z");

  const stopStore = createScopedStore({
    id: "pad-stop-err",
    spaceId: "space-1",
    botId: "bot-1",
    memberUserId: null,
    status: "open",
    notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nBody',
    updatedAt: t0,
  });
  stopStore.prisma.scratchpadItem.updateMany.mockRejectedValueOnce(new Error("db timeout"));
  const stopRunner = createRunWorkContinuation({
    prisma: stopStore.prisma,
    events: stopStore.events,
    spaceId: "space-1",
    botId: "bot-1",
    runId: "run-err-stop",
    threadId: "thread-1",
    memberUserId: null,
    trigger: "user",
    guest: false,
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
  });

  expect(
    await stopRunner({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toBeNull();
  expect(stopStore.prisma.scratchpadItem.updateMany).toHaveBeenCalledTimes(1);
  expect(stopStore.published).toEqual([]);
  expect(sink.events.map((event) => event.message)).toEqual(["work_continuity.stop_note_failed"]);
  expect(stopStore.row.status).toBe("open");

  // Later explicit call still recovers cleanly when the database is back.
  expect(
    await stopRunner({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toBeNull();
  expect(stopStore.row.notes).toContain("spent=9 stop=item_cap");

  sink.events.length = 0;
  const spentRows = [
    {
      id: "pad-a",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: null,
      status: "open",
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=8 stop=run_cap\nA',
      updatedAt: t0,
    },
    {
      id: "pad-b",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: null,
      status: "open",
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=1\nB',
      updatedAt: t0,
    },
    {
      id: "pad-exhausted",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: null,
      status: "open",
      notes:
        'work-continuity: phase=in_progress thread="thread-1" spent=9 stop=item_cap\nExhausted',
      updatedAt: t0,
    },
  ];
  const published: Array<{ spaceId: string; kind: string }> = [];
  let failSecondWrite = true;
  const updateMany = vi.fn(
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
      if (where.id === "pad-b" && failSecondWrite) {
        failSecondWrite = false;
        throw new Error("write failed on second row");
      }
      const target = spentRows.find((row) => row.id === where.id);
      if (
        !target ||
        target.spaceId !== where.spaceId ||
        target.botId !== where.botId ||
        target.memberUserId !== where.memberUserId ||
        target.status !== where.status ||
        target.notes !== where.notes ||
        (where.updatedAt && target.updatedAt.getTime() !== where.updatedAt.getTime())
      ) {
        return { count: 0 };
      }
      target.notes = data.notes;
      target.updatedAt = new Date(target.updatedAt.getTime() + 1);
      return { count: 1 };
    },
  );
  const spentRunner = createRunWorkContinuation({
    prisma: {
      scratchpadItem: {
        findMany: vi.fn(async () =>
          spentRows.map(({ id, status, notes, updatedAt }) => ({ id, status, notes, updatedAt })),
        ),
        updateMany,
      },
      async $transaction<T>(
        work: (tx: { scratchpadItem: { updateMany: typeof updateMany } }) => Promise<T>,
      ): Promise<T> {
        const snapshots = spentRows.map((row) => ({ ...row }));
        try {
          return await work({ scratchpadItem: { updateMany } });
        } catch (error) {
          spentRows.splice(0, spentRows.length, ...snapshots);
          throw error;
        }
      },
    },
    events: {
      publishSpaceChange: vi.fn(async (spaceId: string, kind: string) => {
        published.push({ spaceId, kind });
      }),
    },
    spaceId: "space-1",
    botId: "bot-1",
    runId: "run-err-spent",
    threadId: "thread-1",
    memberUserId: null,
    trigger: "user",
    guest: false,
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
  });

  // pad-a (spent=8, paused) writes first, pad-b throws: transaction rolls back so pad-a keeps spent=8 and stop=run_cap, no signal, no restart.
  expect(
    await spentRunner({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toBeNull();
  expect(updateMany).toHaveBeenCalledTimes(2);
  expect(updateMany.mock.calls.map(([arg]) => arg.where.id)).toEqual(["pad-a", "pad-b"]);
  expect(spentRows[0]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=8 stop=run_cap\nA',
  );
  expect(spentRows[1]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=1\nB',
  );
  expect(spentRows[2]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=9 stop=item_cap\nExhausted',
  );
  expect(published).toEqual([]);
  expect(sink.events.map((event) => event.message)).toEqual(["work_continuity.spent_failed"]);

  // Once the database succeeds, the next explicit turn commits atomically, signals once, and schedules the follow-up.
  expect(
    await spentRunner({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toContain("The work is still open");
  expect(spentRows[0]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=9\nA',
  );
  expect(spentRows[1]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=2\nB',
  );
  expect(spentRows[2]!.notes).toBe(
    'work-continuity: phase=in_progress thread="thread-1" spent=9 stop=item_cap\nExhausted',
  );
  expect(published).toEqual([{ spaceId: "space-1", kind: "scratchpad" }]);
});

it("ignores exhausted items in a mixed batch and only wakes when an available item updates", async () => {
  const sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
  const t0 = new Date("2026-12-18T10:00:00.000Z");
  const rows = [
    {
      id: "pad-exhausted",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: null,
      status: "open",
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=9\nExhausted',
      updatedAt: t0,
    },
    {
      id: "pad-available",
      spaceId: "space-1",
      botId: "bot-1",
      memberUserId: null,
      status: "open",
      notes: 'work-continuity: phase=in_progress thread="thread-1" spent=2\nAvailable',
      updatedAt: t0,
    },
  ];
  const published: Array<{ spaceId: string; kind: string }> = [];
  let conflictAvailable = true;
  const updateMany = vi.fn(
    async ({
      where,
      data,
    }: {
      where: { id: string; status: string; notes: string; updatedAt?: Date };
      data: { notes: string };
    }) => {
      if (where.id === "pad-available" && conflictAvailable) {
        conflictAvailable = false;
        rows[1]!.status = "done";
        rows[1]!.notes = 'work-continuity: phase=done thread="thread-1" spent=2\nFinished';
        rows[1]!.updatedAt = new Date(t0.getTime() + 100);
        return { count: 0 };
      }
      const target = rows.find((row) => row.id === where.id);
      if (
        !target ||
        target.status !== where.status ||
        target.notes !== where.notes ||
        (where.updatedAt && target.updatedAt.getTime() !== where.updatedAt.getTime())
      ) {
        return { count: 0 };
      }
      target.notes = data.notes;
      target.updatedAt = new Date(target.updatedAt.getTime() + 1);
      return { count: 1 };
    },
  );
  const continueOpenWork = createRunWorkContinuation({
    prisma: {
      scratchpadItem: {
        findMany: vi.fn(async () =>
          rows
            .filter((row) => ["open", "parked"].includes(row.status))
            .map(({ id, status, notes, updatedAt }) => ({ id, status, notes, updatedAt })),
        ),
        updateMany,
      },
      async $transaction<T>(
        work: (tx: { scratchpadItem: { updateMany: typeof updateMany } }) => Promise<T>,
      ): Promise<T> {
        const snapshots = rows.map((row) => ({ ...row }));
        try {
          return await work({ scratchpadItem: { updateMany } });
        } catch (error) {
          rows.splice(0, rows.length, ...snapshots);
          throw error;
        }
      },
    },
    events: {
      publishSpaceChange: vi.fn(async (spaceId: string, kind: string) => {
        published.push({ spaceId, kind });
      }),
    },
    spaceId: "space-1",
    botId: "bot-1",
    runId: "run-mixed",
    threadId: "thread-1",
    memberUserId: null,
    trigger: "user",
    guest: false,
    group: false,
    reserved: false,
    quiet: false,
    scratchpadOffered: true,
  });

  // Available item loses the race: exhausted item is never touched or bumped past 9, and no wake runs.
  expect(
    await continueOpenWork({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toBeNull();
  expect(updateMany).toHaveBeenCalledTimes(1);
  expect(updateMany.mock.calls[0]![0].where.id).toBe("pad-available");
  expect(rows[0]!.notes).toContain("spent=9");
  expect(rows[1]!.status).toBe("done");
  expect(published).toEqual([]);
  expect(sink.events.map((event) => event.message)).toEqual(["work_continuity.spent_conflict"]);

  // Reopen the available item without conflict: only the available item bumps, exhausted stays at 9.
  rows[1]!.status = "open";
  rows[1]!.notes = 'work-continuity: phase=in_progress thread="thread-1" spent=2\nAvailable';
  rows[1]!.updatedAt = new Date(t0.getTime() + 200);
  expect(
    await continueOpenWork({ text: "Done.", toolNames: [], aborted: false, pausePending: false }),
  ).toContain("The work is still open");
  expect(rows[0]!.notes).toContain("spent=9");
  expect(rows[1]!.notes).toContain("spent=3");
  expect(published).toEqual([{ spaceId: "space-1", kind: "scratchpad" }]);
});

it("checks only a marked series once, without interrupting other work or a wait", async () => {
  const textOnly = {
    text: "Parere registrato.",
    toolNames: [],
    aborted: false,
    pausePending: false,
  };
  const series = { ...textOnly, questionSeries: {} };
  const check = openWork();
  expect(await check(textOnly)).toBeNull();
  expect(await check(series)).toBeTruthy();
  expect(await check({ ...series, text: "Ora procedo." })).toBeNull();
  expect(await openWork()({ ...series, toolNames: ["write_file"] })).toBeNull();
  expect(await openWork()({ ...series, pausePending: true })).toBeNull();
  expect(await openWork()({ ...series, aborted: true })).toBeNull();
  expect(await openWork({ group: true })(series)).toBeNull();
  expect(
    await openWork({
      loadItems: async () => [{ status: "parked", notes: "work-continuity: phase=waiting_bot" }],
    })(series),
  ).toBeNull();
});

it("checks only the linked wait in this thread and never changes parked notes", async () => {
  const item = {
    id: "series",
    status: "parked",
    notes: 'work-continuity: phase=waiting_user thread="thread-1" spent=2',
  };
  const turn = {
    text: "Registrato.",
    toolNames: [],
    aborted: false,
    pausePending: false,
    questionSeries: { itemId: item.id },
  };
  const noteSpent = vi.fn();
  const check = (...items: (typeof item)[]) =>
    openWork({ loadItems: async () => items, noteSpent });
  expect(await check(item)(turn)).toBeTruthy();
  expect(noteSpent).not.toHaveBeenCalled();
  expect(await check(item)({ ...turn, questionSeries: {} })).toBeNull();
  expect(await check()(turn)).toBeNull();
  for (const other of [
    { ...item, id: "another" },
    { ...item, status: "done" },
    { ...item, notes: "work-continuity: phase=waiting_user" },
    { ...item, notes: item.notes.replace("thread-1", "thread-2") },
    { ...item, notes: item.notes.replace("waiting_user", "waiting_bot") },
    { ...item, notes: item.notes.replace("waiting_user", "in_progress") },
  ]) {
    expect(await check(other)(turn)).toBeNull();
  }
  expect(await check(item, { ...item, id: "another" })(turn)).toBeNull();
  expect(
    await openWork({
      loadItems: async () => {
        throw new Error("offline");
      },
    })(turn),
  ).toBeNull();
});
