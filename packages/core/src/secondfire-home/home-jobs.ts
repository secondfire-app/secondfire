import type { Bot, Group, Routine, RunActivityRow } from "@secondfire/contracts";
import { activitySections } from "../runs/activity-sections.js";
import { isRunWorking } from "../runs/run-state.js";
import { chatSnoozed } from "../threads/chat-snooze.js";
import { sameDay } from "./home-time.js";

export type BotRoutines = { botId: string; routines: readonly Routine[] };

/** A bot at work now. */
export type HomeJob = {
  run: RunActivityRow;
  /** The automation it is part of. */
  routine: Routine | null;
  /** When it started. The app knows that only for an automation. */
  startedAt: number | null;
};

type HomeChat = Pick<Bot, "id" | "unread" | "snoozedUntil">;

/**
 * What the chats do now, what each one finished last and what did not succeed today. A chat that
 * works again no longer counts as failed, and a snoozed chat stays out until it wakes.
 */
export function homeJobs({
  active,
  recent,
  bots,
  groups,
  routines,
  now,
}: {
  active: readonly RunActivityRow[];
  recent: readonly RunActivityRow[];
  bots: readonly HomeChat[];
  groups: readonly Pick<Group, "id" | "unread" | "snoozedUntil">[];
  routines: readonly BotRoutines[];
  now: Date;
}): { working: HomeJob[]; finished: RunActivityRow[]; failed: RunActivityRow[] } {
  const at = now.getTime();
  const { attention, working, settled } = activitySections({
    active,
    recent,
    bots,
    groups,
    now: at,
  });
  const snoozed = new Set(
    [...bots, ...groups].filter((chat) => chatSnoozed(chat, at)).map((chat) => chat.id),
  );
  const byRun = new Map(
    routines
      .flatMap((bot) => bot.routines)
      .flatMap((routine) => (routine.activeRunId ? [[routine.activeRunId, routine] as const] : [])),
  );
  return {
    // Work queued for hours counts as attention there, but here it is still work under way.
    working: [...working, ...attention]
      .filter((run) => isRunWorking(run.status))
      .map((run) => {
        const routine = byRun.get(run.runId) ?? null;
        return {
          run,
          routine,
          startedAt: routine?.lastRunAt ? Date.parse(routine.lastRunAt) : null,
        };
      }),
    finished: recent.filter(
      (run) => run.status === "completed" && !snoozed.has(run.groupId ?? run.botId),
    ),
    failed: [...attention, ...settled]
      .filter((run) => run.status === "failed" && sameDay(new Date(run.updatedAt), now))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
  };
}

/** The next start of an automation. */
export type HomeStart = { botId: string; routine: Routine; at: number };

/**
 * When the automations start next, soonest first. One that starts on an event has no time, so it
 * is not here, and one the server calls late stands apart: its time has passed and nothing started.
 */
export function homeStarts(
  bots: readonly BotRoutines[],
  now: Date,
): Record<"late" | "today" | "tomorrow" | "later", HomeStart[]> {
  const starts = bots
    .flatMap(({ botId, routines }) =>
      routines.flatMap((routine) =>
        routine.active && routine.nextRunAt
          ? [{ botId, routine, at: Date.parse(routine.nextRunAt) }]
          : [],
      ),
    )
    .sort((a, b) => a.at - b.at);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const late = starts.filter((start) => start.routine.scheduleDelayed);
  const due = starts.filter((start) => !start.routine.scheduleDelayed);
  return {
    late,
    // A start a few seconds old is on its way, so it is still today's.
    today: due.filter((start) => start.at < tomorrow.getTime()),
    tomorrow: due.filter((start) => sameDay(new Date(start.at), tomorrow)),
    later: due.filter(
      (start) => start.at >= tomorrow.getTime() && !sameDay(new Date(start.at), tomorrow),
    ),
  };
}
