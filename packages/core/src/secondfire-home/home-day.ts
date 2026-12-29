import type { DashboardCardItem } from "@secondfire/contracts";
import type { HomeAppointment } from "./home-appointments.js";
import { coversDay } from "./home-appointments.js";
import type { BotRoutines, HomeJob, HomeStart } from "./home-jobs.js";
import { sameDay } from "./home-time.js";

/** In the order a person looks for them. */
const MARK_KINDS = ["waiting", "running", "failed", "planned", "done", "ran"] as const;

/** One thing a bot did, does or will do today. Times are minutes from midnight. */
export type DayMark = {
  id: string;
  kind: (typeof MARK_KINDS)[number];
  label: string;
  /** Null when it began before today, or when the app does not know. */
  from: number | null;
  /** For a completed or failed job, the start of the span that ends at the listed time. */
  since?: number;
  /** Set for what an automation starts. */
  routineId?: string;
};

export type DayLane = { botId: string; marks: DayMark[] };

const FIRST_HOUR = 8;
const LAST_HOUR = 19;

const minuteOf = (at: Date) => at.getHours() * 60 + at.getMinutes();

/**
 * Today, bot by bot. A job has a span only with a real start. The last update is never a start.
 */
export function homeDay({
  cards,
  working,
  finished,
  failed,
  starts,
  routines,
  cardTitle,
  jobTitle,
  now,
}: {
  cards: readonly DashboardCardItem[];
  working: readonly HomeJob[];
  finished: readonly HomeJob[];
  failed: readonly HomeJob[];
  /** What still starts today. */
  starts: readonly HomeStart[];
  routines: readonly BotRoutines[];
  cardTitle: (card: DashboardCardItem) => string;
  jobTitle: (job: HomeJob) => string;
  now: Date;
}): DayLane[] {
  const lanes = new Map<string, DayMark[]>();
  const add = (botId: string, mark: DayMark) => {
    const marks = lanes.get(botId);
    if (marks) marks.push(mark);
    else lanes.set(botId, [mark]);
  };
  const today = (at: number | string) => {
    const date = new Date(at);
    return sameDay(date, now) ? minuteOf(date) : null;
  };
  // Both a card and a job under way reach the present, so a bot shows only one: the card.
  for (const card of cards) {
    if (lanes.has(card.botId)) continue;
    const from = today(card.createdAt);
    add(card.botId, { id: card.id, kind: "waiting", label: cardTitle(card), from });
  }
  const addJob = (kind: DayMark["kind"], job: HomeJob, from: number | null) => {
    const started = job.run.home?.startedAt;
    const since = started && Date.parse(started) <= now.getTime() ? today(started) : null;
    add(job.run.botId, {
      id: job.run.runId,
      kind,
      label: jobTitle(job),
      from: kind === "running" ? since : from,
      ...(since !== null && from !== null && since < from && { since }),
      routineId: job.routine?.id,
    });
  };
  for (const job of working) if (!lanes.has(job.run.botId)) addJob("running", job, null);
  const addEnded = (kind: "done" | "failed", jobs: readonly HomeJob[]) => {
    for (const job of jobs) {
      const from = today(job.run.updatedAt);
      if (from !== null) addJob(kind, job, from);
    }
  };
  addEnded("failed", failed);
  addEnded("done", finished);
  // What these started is there already, under way or with how it ended.
  const shown = new Set([...lanes.values()].flat().map(({ routineId }) => routineId));
  for (const { botId, routine, at } of starts) {
    const from = today(at);
    if (from !== null)
      add(botId, {
        id: `${routine.id}:next`,
        kind: "planned",
        label: routine.name,
        from,
        routineId: routine.id,
      });
  }
  for (const { botId, routines: own } of routines) {
    for (const { id, name, lastRunAt } of own) {
      const from = lastRunAt && !shown.has(id) ? today(lastRunAt) : null;
      if (from !== null)
        add(botId, { id: `${id}:last`, kind: "ran", label: name, from, routineId: id });
    }
  }
  const nowMinute = minuteOf(now);
  const distance = (mark: DayMark) => Math.abs((mark.from ?? nowMinute) - nowMinute);
  const rank = (mark: DayMark) => MARK_KINDS.indexOf(mark.kind);
  const isOpen = (mark: DayMark) => mark.kind === "waiting" || mark.kind === "running";
  // Requests and jobs under way keep the order of their own lists, the rest goes by nearness.
  const byInterest = (a: DayMark, b: DayMark) =>
    rank(a) - rank(b) || (isOpen(a) ? 0 : distance(a) - distance(b));
  return [...lanes]
    .map(([botId, marks]) => ({ botId, marks, best: [...marks].sort(byInterest)[0]! }))
    .sort((a, b) => byInterest(a.best, b.best))
    .map(({ botId, marks }) => ({
      botId,
      marks: marks.sort((a, b) => (a.from ?? 0) - (b.from ?? 0)),
    }));
}

/** Marks with no start time go beside the present in the text views. */
export function orderedDay(day: readonly DayLane[], nowMinute: number) {
  return day
    .flatMap(({ botId, marks }) => marks.map((mark) => ({ ...mark, botId })))
    .sort((a, b) => (a.from ?? nowMinute) - (b.from ?? nowMinute));
}

/** The hours to draw for the lanes on screen: a working day, wider when something falls outside. */
export function dayHours(
  lanes: readonly DayLane[],
  now: Date,
  appointments: readonly HomeAppointment[] = [],
): { firstHour: number; lastHour: number } {
  const minutes = [
    minuteOf(now),
    ...appointments.flatMap((item) =>
      item.from === null || coversDay(item)
        ? []
        : [item.from, item.until === null ? item.from : item.until - 1],
    ),
    ...lanes.flatMap(({ marks }) =>
      marks.flatMap((mark) => (mark.from === null ? [] : [mark.since ?? mark.from, mark.from])),
    ),
  ];
  return {
    firstHour: Math.min(FIRST_HOUR, Math.floor(Math.min(...minutes) / 60)),
    lastHour: Math.max(LAST_HOUR, Math.floor(Math.max(...minutes) / 60) + 1),
  };
}
