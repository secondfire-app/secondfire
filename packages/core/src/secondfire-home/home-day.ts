import type { DashboardCardItem, RunActivityRow } from "@secondfire/contracts";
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
  /** The card, the automation or the job it stands for. */
  card?: DashboardCardItem;
  routineId?: string;
  run?: RunActivityRow;
};

export type DayLane = { botId: string; marks: DayMark[] };

const FIRST_HOUR = 8;
const LAST_HOUR = 19;

const minuteOf = (at: Date) => at.getHours() * 60 + at.getMinutes();

/**
 * Today, bot by bot, from facts the app already holds. An automation that ran shows only its
 * start and a job that ended only its end, because the app does not know the other one.
 */
export function homeDay({
  cards,
  working,
  finished,
  failed,
  starts,
  routines,
  describe,
  now,
}: {
  cards: readonly DashboardCardItem[];
  working: readonly HomeJob[];
  finished: readonly RunActivityRow[];
  failed: readonly RunActivityRow[];
  /** What still starts today. */
  starts: readonly HomeStart[];
  routines: readonly BotRoutines[];
  describe: (run: RunActivityRow) => string;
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
    add(card.botId, { id: card.id, kind: "waiting", label: card.title, from, card });
  }
  for (const { run, routine, startedAt } of working) {
    if (lanes.has(run.botId)) continue;
    const from = startedAt === null ? null : today(startedAt);
    const label = routine?.name ?? describe(run);
    add(run.botId, { id: run.runId, kind: "running", label, from, routineId: routine?.id, run });
  }
  const addEnded = (kind: "done" | "failed", runs: readonly RunActivityRow[]) => {
    for (const run of runs) {
      const from = today(run.updatedAt);
      if (from !== null) add(run.botId, { id: run.runId, kind, label: describe(run), from, run });
    }
  };
  addEnded("failed", failed);
  addEnded("done", finished);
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
  const underWay = new Set(working.flatMap(({ routine }) => (routine ? [routine.id] : [])));
  for (const { botId, routines: own } of routines) {
    for (const { id, name, lastRunAt } of own) {
      const from = lastRunAt && !underWay.has(id) ? today(lastRunAt) : null;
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

/** The hours to draw for the lanes on screen: a working day, wider when something falls outside. */
export function dayHours(
  lanes: readonly DayLane[],
  now: Date,
): { firstHour: number; lastHour: number } {
  const minutes = [
    minuteOf(now),
    ...lanes.flatMap(({ marks }) => marks.flatMap((mark) => mark.from ?? [])),
  ];
  return {
    firstHour: Math.min(FIRST_HOUR, Math.floor(Math.min(...minutes) / 60)),
    lastHour: Math.max(LAST_HOUR, Math.floor(Math.max(...minutes) / 60) + 1),
  };
}
