import type { DashboardCardItem, Routine, RunActivityRow, SpaceBot } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { inboundRoutineBlock } from "../routines/inbound-routine.js";
import {
  dayHours,
  firstName,
  homeDay,
  homeJobs,
  homeStarts,
  initials,
  isOpening,
  needsYou,
  readHomeRequests,
  waitingFor,
  waitsFor,
  waitsInSpace,
} from "./index.js";

const now = new Date(2027, 0, 12, 14, 36);
const at = (hour: number, minute = 0, day = 12) =>
  new Date(2027, 0, day, hour, minute).toISOString();

const run = (botId: string, status: RunActivityRow["status"], values = {}) =>
  ({
    runId: `run-${botId}`,
    botId,
    groupId: null,
    threadId: `chat-${botId}`,
    status,
    trigger: "user",
    promptSnippet: `Job of ${botId}`,
    updatedAt: at(14),
    ...values,
  }) as RunActivityRow;

const routine = (id: string, values: Partial<Routine> = {}) =>
  ({
    id,
    name: `Automation ${id}`,
    active: true,
    lastRunAt: null,
    nextRunAt: null,
    ...values,
  }) as Routine;

const card = (botId: string, values: Partial<DashboardCardItem> = {}) =>
  ({
    id: `card-${botId}`,
    botId,
    title: `Question of ${botId}`,
    createdAt: at(14, 28),
    canAnswer: true,
    ...values,
  }) as DashboardCardItem;

const chat = (id: string, values = {}) => ({
  id,
  threadId: `chat-${id}`,
  unread: false,
  preview: "",
  ...values,
});
const chats = (...ids: string[]) => ids.map((id) => chat(id));
const jobs = (values: Partial<Parameters<typeof homeJobs>[0]>) =>
  homeJobs({ active: [], recent: [], bots: [], groups: [], routines: [], now, ...values });

it("keeps the first page's computer requests while looking past other people's cards", async () => {
  const takeovers = [{ botId: "site", threadId: "chat-site", groupId: null }];
  const next = { createdAt: at(14), seq: 1, threadId: "chat-buyer" };
  const page = {
    items: [card("buyer", { canAnswer: false })],
    pendingCount: 1,
    bots: [],
    home: { takeovers, next },
  };
  expect(needsYou(page)).toBeNull();
  const result = await readHomeRequests(async (before) =>
    before
      ? {
          items: [card("quotes")],
          pendingCount: 1,
          bots: [],
          home: { takeovers: [] },
        }
      : page,
  );
  expect(needsYou(result)).toMatchObject({
    cards: [{ botId: "quotes" }],
    screens: takeovers,
    count: 2,
  });
});

it("never publishes a count from a truncated or failed last page", async () => {
  const first = {
    items: [card("quotes")],
    pendingCount: 1,
    bots: [],
    home: { takeovers: [], next: { createdAt: at(11), seq: 2, threadId: "chat-quotes" } },
  };
  await expect(
    readHomeRequests(async (before) =>
      before ? { items: [], pendingCount: 1, bots: [], home: { takeovers: [] } } : first,
    ),
  ).rejects.toThrow();
  await expect(
    readHomeRequests(async (before) => {
      if (before) throw new Error("offline");
      return first;
    }),
  ).rejects.toThrow("offline");
});

it("says that a bot waits for this person only where nobody else can be the one it asked", () => {
  const own = { threadStatus: "waiting_input", conversationMode: "private" } as const;
  const common = { threadStatus: "waiting_takeover", conversationMode: "shared" } as const;
  expect(waitsFor(own, { shared: true })).toBe("you");
  expect(waitsFor(common, { shared: true })).toBe("someone");
  expect(waitsFor(common, { shared: false })).toBe("you");
  expect(waitsFor({ ...common, threadStatus: "running" }, { shared: true })).toBeNull();
  const bots = [common as SpaceBot];
  expect([true, false].map((shared) => waitsInSpace({ shared, bots }))).toEqual([false, true]);
});

it("tells the question a new bot opens with from the ones it asks while it works", () => {
  const ask = { kind: "ask", text: "What do I start with?" } as const;
  const focus = { kind: "choice" as const, question: "And first?", options: [] };
  const opens = (values: Partial<DashboardCardItem>) => isOpening(card("quotes", values));
  expect(opens({ block: ask, trigger: "created", runId: "run-1" })).toBe(true);
  expect(opens({ block: focus, trigger: null, runId: null })).toBe(true);
  expect(opens({ block: ask, trigger: "user", runId: "run-1" })).toBe(false);
  const approval = { ...ask, approvalEffectId: "effect-1" };
  expect(opens({ block: approval, trigger: "created", runId: "run-1" })).toBe(false);
});

describe("homeJobs", () => {
  it("keeps what a busy chat finished, but not that it failed before starting again", () => {
    const result = jobs({
      active: [run("quotes", "running"), run("lists", "queued")],
      recent: [
        run("quotes", "completed"),
        run("lists", "failed"),
        run("buyer", "completed"),
        run("site", "cancelled"),
      ],
      bots: chats("quotes", "lists", "buyer", "site"),
    });
    expect(result.working.map((job) => job.run.botId)).toEqual(["quotes", "lists"]);
    expect(result.finished.map((job) => job.run.botId)).toEqual(["quotes", "buyer"]);
    expect(result.failed).toEqual([]);
  });

  it("leaves a snoozed chat out until it wakes", () => {
    const bots = [chat("quotes", { snoozedUntil: at(18) }), ...chats("buyer")];
    const recent = [run("quotes", "completed"), run("buyer", "completed")];
    expect(jobs({ recent, bots }).finished.map((job) => job.run.botId)).toEqual(["buyer"]);
  });

  it("gives a job the newest message of its own chat, but not one about the next job", () => {
    const recent = [
      run("quotes", "completed"),
      run("buyer", "completed"),
      run("site", "completed", { threadId: "another-chat" }),
      run("lists", "completed"),
    ];
    const result = jobs({
      active: [run("buyer", "waiting_input")],
      recent,
      bots: [
        chat("quotes", { preview: "The offer is ready.\n\n- Two pages" }),
        chat("buyer", { preview: "Which hinges do I order?" }),
        chat("site", { preview: "The photos are online." }),
        chat("lists", { preview: "word ".repeat(60) }),
      ],
    });
    const [quotes, buyer, site, lists] = result.finished.map((job) => job.lastWords);
    expect([quotes, buyer, site]).toEqual(["The offer is ready. - Two pages", "", ""]);
    expect(lists).toMatch(/^word .* word…$/);
    expect(lists?.length).toBeLessThanOrEqual(120);
  });

  it("names the automation of a job by what it asks, and gives up between two alike", () => {
    const long = `Read the mail that came in and ${"answer what is easy, ".repeat(8)}then stop`;
    const cut = `${long.slice(0, 118).trimEnd()}…`;
    const watch: Routine["watch"] = {
      kind: "files",
      paths: ["inbox"],
      everyMinutes: 15,
      loud: false,
    };
    const named = (promptSnippet: string, trigger = "routine") =>
      jobs({
        active: [run("lists", "running", { trigger, promptSnippet })],
        bots: chats("lists"),
        routines: [
          { botId: "buyer", routines: [routine("elsewhere", { prompt: "Send the offers" })] },
          {
            botId: "lists",
            routines: [
              routine("prices", { prompt: "Check the\n  oak prices" }),
              routine("mail", { prompt: long }),
              routine("twin", { prompt: "Close the till" }),
              routine("other-twin", { prompt: "Close the till" }),
              routine("watch", { prompt: "Read what came in", watch }),
            ],
          },
        ],
      }).working[0]?.routine?.id;
    expect(named("Check the oak prices")).toBe("prices");
    expect(named(cut)).toBe("mail");
    expect(named("Read what came in This run was started because someth…")).toBe("watch");
    // An event quotes the automation by name, with what it asks after it.
    const quoted = inboundRoutineBlock({ name: "Automation mail", prompt: "Read the mail" });
    expect(named(quoted.replace(/\s+/g, " "), "webhook")).toBe("mail");
    expect(named('{"order": 14}', "webhook")).toBeUndefined();
    // The same words from a person are a job of the chat.
    expect(named("Check the oak prices", "user")).toBeUndefined();
    expect(named("Check the oak prices and the ash ones")).toBeUndefined();
    expect(named("Close the till")).toBeUndefined();
    expect(named("Send the offers")).toBeUndefined();
    expect(named("")).toBeUndefined();
  });

  it("keeps today's failures, read or not, and drops yesterday's", () => {
    const { failed } = jobs({
      recent: [
        run("quotes", "failed", { updatedAt: at(9) }),
        run("buyer", "failed", { updatedAt: at(11) }),
        run("site", "failed", { updatedAt: at(18, 0, 11) }),
      ],
      bots: [chat("quotes", { unread: true }), ...chats("buyer", "site")],
    });
    expect(failed.map((job) => job.run.botId)).toEqual(["buyer", "quotes"]);
  });
});

it("sorts the next starts by day and keeps a late automation apart", () => {
  const starts = homeStarts(
    [
      {
        botId: "books",
        routines: [
          routine("till", { nextRunAt: at(17, 30) }),
          routine("paused", { nextRunAt: at(16), active: false }),
          routine("on-event"),
          routine("late", { nextRunAt: at(9), scheduleDelayed: true }),
        ],
      },
      {
        botId: "lists",
        routines: [
          routine("friday", { nextRunAt: at(8, 0, 15) }),
          routine("morning", { nextRunAt: at(7, 0, 13) }),
          routine("soon", { nextRunAt: at(15) }),
        ],
      },
    ],
    now,
  );
  const names = Object.fromEntries(
    Object.entries(starts).map(([day, list]) => [day, list.map((start) => start.routine.id)]),
  );
  expect(names).toEqual({
    late: ["late"],
    today: ["soon", "till"],
    tomorrow: ["morning"],
    later: ["friday"],
  });
});

describe("homeDay", () => {
  const day = (values: Partial<Parameters<typeof homeDay>[0]>) =>
    homeDay({
      cards: [],
      working: [],
      finished: [],
      failed: [],
      starts: [],
      routines: [],
      cardTitle: ({ title }) => title,
      jobTitle: ({ run }) => run.promptSnippet,
      now,
      ...values,
    });

  const job = (item: RunActivityRow, routine: Routine | null = null) => ({
    run: item,
    routine,
    lastWords: "",
  });

  it("uses a known start for the day, leaving unknown or reversed intervals as points", () => {
    const lanes = day({
      working: [job(run("buyer", "running", { home: { startedAt: at(14, 2) } }))],
      finished: [
        job(run("lists", "completed", { updatedAt: at(9), home: { startedAt: at(6, 48) } })),
        job(run("notes", "completed", { updatedAt: at(10), home: { startedAt: at(12) } })),
        job(run("site", "completed", { updatedAt: at(11) })),
      ],
    });
    const first = (id: string) => lanes.find((lane) => lane.botId === id)?.marks[0];
    expect(first("buyer")?.from).toBe(14 * 60 + 2);
    expect(first("lists")).toMatchObject({ since: 6 * 60 + 48, from: 9 * 60 });
    expect(first("notes")?.since).toBeUndefined();
    expect(first("site")?.since).toBeUndefined();
    expect(dayHours(lanes, now).firstHour).toBe(6);
  });

  it("follows the requests, then the jobs under way, then what is nearest to now", () => {
    const till = routine("till", { nextRunAt: at(17, 30) });
    const prices = routine("prices", { lastRunAt: at(14, 2) });
    const mail = routine("mail", { lastRunAt: at(9, 5) });
    const lanes = day({
      // The first card is the first on the page too, whatever the hour of the others.
      cards: [card("quotes"), card("leave", { createdAt: at(18, 0, 11) })],
      working: [job(run("lists", "running"), prices), job(run("buyer", "running"))],
      // One that ended another day is not part of this one.
      finished: [
        job(run("site", "completed")),
        job(run("sales", "completed", { updatedAt: at(18, 0, 11) })),
      ],
      starts: [{ botId: "books", routine: till, at: Date.parse(at(17, 30)) }],
      routines: [
        { botId: "lists", routines: [prices] },
        { botId: "desk", routines: [mail] },
      ],
    });
    expect(lanes.map((lane) => [lane.botId, ...lane.marks.map((mark) => mark.kind)])).toEqual([
      ["quotes", "waiting"],
      ["leave", "waiting"],
      // The automation under way is not also one that ran.
      ["lists", "running"],
      ["buyer", "running"],
      ["books", "planned"],
      ["site", "done"],
      ["desk", "ran"],
    ]);
    // Nobody knows when a job began, and a request from another day began before this one.
    expect(lanes.slice(0, 4).map((lane) => lane.marks[0]?.from)).toEqual([
      14 * 60 + 28,
      null,
      null,
      null,
    ]);
  });

  it("shows an automation that has ended once, with how it ended", () => {
    const mail = routine("mail", { lastRunAt: at(9, 5) });
    const [lane] = day({
      failed: [job(run("desk", "failed", { updatedAt: at(9, 7) }), mail)],
      routines: [{ botId: "desk", routines: [mail] }],
    });
    expect(lane?.marks.map(({ kind, from }) => [kind, from])).toEqual([["failed", 9 * 60 + 7]]);
  });

  it("widens the hours only for what is on screen", () => {
    const night = { botId: "books", routine: routine("night"), at: Date.parse(at(22, 40)) };
    const lanes = day({
      starts: [night],
      routines: [{ botId: "desk", routines: [routine("dawn", { lastRunAt: at(5, 50) })] }],
    });
    expect(dayHours(lanes, now)).toEqual({ firstHour: 5, lastHour: 23 });
    expect(dayHours(lanes.slice(0, 1), now)).toEqual({ firstHour: 8, lastHour: 23 });
    expect(dayHours([], now)).toEqual({ firstHour: 8, lastHour: 19 });
  });
});

it("rounds a wait down to its largest unit", () => {
  expect(waitingFor(at(14, 28), now)).toEqual({ unit: "minutes", count: 8 });
  expect(waitingFor(at(12, 30), now)).toEqual({ unit: "hours", count: 2 });
  expect(waitingFor(at(9, 0, 10), now)).toEqual({ unit: "days", count: 2 });
});

it("takes a name as people write it, and never an address", () => {
  const names = ["Marta Righi", "Ana  Maria de Souza", "Bo", "marta@example.com", ""];
  expect(names.map(firstName)).toEqual(["Marta", "Ana", "Bo", "", ""]);
  expect(names.map(initials)).toEqual(["MR", "AS", "B", "", ""]);
});
