import type {
  DashboardCardItem,
  MessageBlock,
  Routine,
  RunActivityRow,
} from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import {
  cardSubject,
  dayHours,
  firstName,
  homeDay,
  homeJobs,
  homeStarts,
  initials,
  needsYou,
  waitingFor,
} from "./index.js";

const now = new Date(2027, 0, 12, 14, 36);
const at = (hour: number, minute = 0, day = 12) =>
  new Date(2027, 0, day, hour, minute).toISOString();

const run = (botId: string, status: RunActivityRow["status"], values = {}) =>
  ({
    runId: `run-${botId}`,
    botId,
    groupId: null,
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

const chats = (...ids: string[]) => ids.map((id) => ({ id, unread: false }));
const jobs = (values: Partial<Parameters<typeof homeJobs>[0]>) =>
  homeJobs({ active: [], recent: [], bots: [], groups: [], routines: [], now, ...values });

describe("needsYou", () => {
  it("counts the cards the person may answer and the bots stopped at a screen", () => {
    const result = needsYou(
      {
        items: [card("quotes"), card("buyer", { canAnswer: false })],
        pendingCount: 2,
        bots: [],
      },
      [
        { id: "site", threadStatus: "waiting_takeover" },
        { id: "quotes", threadStatus: "waiting_input" },
      ],
    );
    expect(result.cards.map((item) => item.botId)).toEqual(["quotes"]);
    expect(result.screens.map((bot) => bot.id)).toEqual(["site"]);
    expect(result).toMatchObject({ count: 2, more: false });
  });

  it("says when the server holds more cards than it sent", () => {
    expect(needsYou({ items: [card("quotes")], pendingCount: 7, bots: [] }, []).more).toBe(true);
  });
});

describe("cardSubject", () => {
  const ask = (values: object) => ({ kind: "ask", text: "Go ahead?", ...values }) as MessageBlock;

  it("names the email that would leave", () => {
    const values = { kind: "email", to: "elena@example.com", subject: "Quote 14", body: "Hello" };
    expect(cardSubject(ask({ outgoingDraft: { values } }))).toEqual({
      kind: "email",
      title: "Quote 14",
      detail: "elena@example.com",
      text: "Hello",
    });
  });

  it("leaves a command to its card, where it is read whole", () => {
    expect(cardSubject(ask({ detail: "rm -r old", detailFormat: "code" }))).toBeNull();
    expect(cardSubject(ask({ detail: "Two **files**\nin all" }))?.title).toBe("Two files in all");
  });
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
    expect(result.finished.map((item) => item.botId)).toEqual(["quotes", "buyer"]);
    expect(result.failed).toEqual([]);
  });

  it("leaves a snoozed chat out until it wakes", () => {
    const bots = [{ id: "quotes", unread: false, snoozedUntil: at(18) }, ...chats("buyer")];
    const recent = [run("quotes", "completed"), run("buyer", "completed")];
    expect(jobs({ recent, bots }).finished.map((item) => item.botId)).toEqual(["buyer"]);
  });

  it("knows since when only an automation has been at work", () => {
    const active = [run("quotes", "running"), run("lists", "running")];
    const routines = [
      {
        botId: "lists",
        routines: [routine("prices", { activeRunId: "run-lists", lastRunAt: at(14, 2) })],
      },
    ];
    const { working } = jobs({ active, routines, bots: chats("quotes", "lists") });
    expect(working.map((job) => [job.run.botId, job.startedAt])).toEqual([
      ["quotes", null],
      ["lists", Date.parse(at(14, 2))],
    ]);
  });

  it("keeps today's failures, read or not, and drops yesterday's", () => {
    const { failed } = jobs({
      recent: [
        run("quotes", "failed", { updatedAt: at(9) }),
        run("buyer", "failed", { updatedAt: at(11) }),
        run("site", "failed", { updatedAt: at(18, 0, 11) }),
      ],
      bots: [{ id: "quotes", unread: true }, ...chats("buyer", "site")],
    });
    expect(failed.map((item) => item.botId)).toEqual(["buyer", "quotes"]);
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
      describe: (item) => item.promptSnippet,
      now,
      ...values,
    });

  it("follows the requests, then the jobs under way, then what is nearest to now", () => {
    const till = routine("till", { nextRunAt: at(17, 30) });
    const prices = routine("prices", { activeRunId: "run-lists", lastRunAt: at(14, 2) });
    const mail = routine("mail", { lastRunAt: at(9, 5) });
    const lanes = day({
      // The first card is the first on the page too, whatever the hour of the others.
      cards: [card("quotes"), card("leave", { createdAt: at(18, 0, 11) })],
      working: [
        { run: run("lists", "running"), routine: prices, startedAt: Date.parse(at(14, 2)) },
        { run: run("buyer", "running"), routine: null, startedAt: null },
      ],
      // One that ended another day is not part of this one.
      finished: [run("site", "completed"), run("sales", "completed", { updatedAt: at(18, 0, 11) })],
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
    // A start is written only where the app knows it: today, and not for a job of a chat.
    expect(lanes.slice(0, 4).map((lane) => lane.marks[0]?.from)).toEqual([
      14 * 60 + 28,
      null,
      14 * 60 + 2,
      null,
    ]);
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
