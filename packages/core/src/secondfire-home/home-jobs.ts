import type { Bot, Group, Routine, RunActivityRow } from "@secondfire/contracts";
import { truncatePlainText } from "../messages/markdown-plain.js";
import { inboundRoutineBlock } from "../routines/inbound-routine.js";
import { activitySections } from "../runs/activity-sections.js";
import { isRunWorking } from "../runs/run-state.js";
import { chatSnoozed } from "../threads/chat-snooze.js";
import { homeMidnight, sameDay } from "./home-time.js";

export type BotRoutines = { botId: string; routines: readonly Routine[] };

/** What a bot does or did, with the time it started where the server can confirm it. */
export type HomeJob = {
  run: RunActivityRow;
  /** The automation it is part of. */
  routine: Routine | null;
  /** The newest message of its chat. For one that ended, that is what the bot answered. */
  lastWords: string;
};

type ChatFields = "id" | "threadId" | "unread" | "snoozedUntil" | "preview";
type HomeChat = Pick<Bot, ChatFields>;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** As much of a message as the server sends of what a job was asked. */
const MAX_WORDS = 120;
function beginningOf(message: string): string {
  const text = oneLine(message);
  return text.length > MAX_WORDS ? `${truncatePlainText(text, MAX_WORDS - 1).trimEnd()}…` : text;
}

/**
 * The automation a job is part of. A job carries only the beginning of what it was asked, so this
 * looks for the one automation of the same bot that asks the same thing, and gives up between two.
 */
function routineOf(run: RunActivityRow, bots: readonly BotRoutines[]): Routine | null {
  const asked = run.promptSnippet.replace(/…$/, "");
  if (!asked) return null;
  const own = bots.flatMap(({ botId, routines }) => (botId === run.botId ? routines : []));
  // An event says by name which automations it starts.
  if (run.trigger === "webhook")
    return (
      own.find(({ name }) =>
        asked.startsWith(oneLine(inboundRoutineBlock({ name, prompt: "" }))),
      ) ?? null
    );
  if (run.trigger !== "routine") return null;
  const cut = asked !== run.promptSnippet;
  const same = own.filter(({ prompt }) => oneLine(prompt) === asked);
  const close = own.filter(({ prompt, watch }) => {
    const text = oneLine(prompt);
    // One that starts when something changes also says what did, after its own words.
    return (cut && text.startsWith(asked)) || (watch && asked.startsWith(text));
  });
  const [found, other] = same.length > 0 ? same : close;
  return found && !other ? found : null;
}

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
  groups: readonly (Pick<Group, Exclude<ChatFields, "threadId">> &
    Partial<Pick<Group, "threadId">>)[];
  routines: readonly BotRoutines[];
  now: Date;
}): Record<"working" | "finished" | "failed", HomeJob[]> {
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
  const chats = new Map([...bots, ...groups].map((chat) => [chat.id, chat]));
  const busy = new Set(active.map(({ threadId }) => threadId));
  const lastWordsOf = ({ groupId, botId, threadId, status }: RunActivityRow) => {
    const chat = chats.get(groupId ?? botId);
    // A bot has other chats beside its own, and one that goes on already speaks of its next job.
    const goesOn = status === "completed" && busy.has(threadId);
    return chat?.threadId === threadId && !goesOn ? beginningOf(chat.preview) : "";
  };
  const jobs = (runs: readonly RunActivityRow[]) =>
    runs.map((run) => ({
      run,
      routine: routineOf(run, routines),
      lastWords: lastWordsOf(run),
    }));
  return {
    // Work queued for hours counts as attention there, but here it is still work under way.
    working: jobs([...working, ...attention].filter((run) => isRunWorking(run.status))),
    finished: jobs(
      recent.filter((run) => run.status === "completed" && !snoozed.has(run.groupId ?? run.botId)),
    ),
    failed: jobs(
      [...attention, ...settled]
        .filter((run) => run.status === "failed" && sameDay(new Date(run.updatedAt), now))
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    ),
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
  const tomorrow = homeMidnight(now, 1);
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
