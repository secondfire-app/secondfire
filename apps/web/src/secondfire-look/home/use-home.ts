import type { Bot, Group, RunActivityRow, Space } from "@secondfire/contracts";
import { ROUTINE_MENTION_BATCH_MAX } from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import {
  appointmentRange,
  currentPhoneCalls,
  homeAppointments,
  homeJobs,
  homeMidnight,
  homeStarts,
  isOpening,
  needsYou,
  phoneWork,
} from "@secondfire/core/secondfire-home";
import type { UseQueryResult } from "@tanstack/react-query";
import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import { useLab } from "../../lib/use-lab";
import { usePhoneFollowUps } from "../calls/use-phone-follow-ups";
import { useSpaceName } from "../company/space-names";
import { useCompanyRequests } from "../company/use-company-requests";
import { useDecisionStage } from "../decisions/later";
import { cardsQuery, rosterQuery, useLookQueries } from "../look-reads";
import { useOnline } from "../online";
import { useResults } from "../results/use-results";

/** Whether what a tile shows was read, and when. */
export type Reading = {
  /** Never read yet: the answer is on its way, or nothing will bring it without a new try. */
  missing: "waiting" | "failed" | null;
  /** The last try failed, so what shows is from `at`. */
  old: boolean;
  at: number;
  retry: () => void;
};

// A signal can start another read as soon as the first one times out. With no cached data
// the query goes back to pending, but the warning should stay until a read succeeds.
type HomeRead = Pick<
  UseQueryResult<unknown>,
  "data" | "isError" | "fetchStatus" | "errorUpdatedAt" | "dataUpdatedAt"
> & { refetch: () => Promise<unknown> };
const isStuck = (read: HomeRead) =>
  read.isError ||
  (read.data === undefined && (read.fetchStatus === "paused" || read.errorUpdatedAt > 0));

export function readingOf(...reads: HomeRead[]): Reading {
  const stuck = reads.some(isStuck);
  const missing = reads.some((read) => read.data === undefined);
  return {
    missing: missing ? (stuck ? "failed" : "waiting") : null,
    old: stuck && !missing,
    at: Math.min(...reads.map((read) => read.dataUpdatedAt)),
    retry: () => {
      for (const read of reads) if (isStuck(read)) void read.refetch();
    },
  };
}

// The server says what changed while the page is open. These catch what it missed.
const live = { refetchOnWindowFocus: "always", refetchOnReconnect: "always" } as const;
// The frame keeps these up to date on every page, so opening Home reads them only when they are old.
const inFrame = { ...live, refetchOnMount: true } as const;
const NO_BOTS: Bot[] = [];
const NO_GROUPS: Group[] = [];
const NO_RUNS: RunActivityRow[] = [];
const NO_JOBS: HomeJob[] = [];
const NO_SPACES: readonly Space[] = [];

/** Read the bot lists once, however many bots there are. */
function useBotDay(now: Date, allResults: boolean) {
  const queries = useLookQueries();
  const cardPage = useLab("dashboard");
  const me = useQuery(queries.me.queryOptions());
  const roster = useQuery({ ...rosterQuery(queries), ...inFrame });
  const cards = useQuery({ ...cardsQuery(queries), ...inFrame, enabled: cardPage });
  const company = useCompanyRequests(
    queries,
    cardPage,
    roster.isError ? undefined : roster.data,
    inFrame.refetchOnMount,
  );
  const displayName = useSpaceName();
  const active = useQuery({
    ...queries.runs.list.queryOptions({ input: { filter: "active", home: true } }),
    ...live,
  });
  const recent = useQuery({
    ...queries.runs.list.queryOptions({ input: { filter: "recent", home: true } }),
    ...live,
  });
  const bots = roster.data?.current.bots ?? NO_BOTS;
  const groups = roster.data?.current.groups ?? NO_GROUPS;
  // In one order, so moving a chat in the list does not read them again.
  const botIds = bots.map((bot) => bot.id).sort();
  const automations = useQuery({
    ...queries.routines.listForMentions.queryOptions({ input: { botIds } }),
    ...live,
    enabled: botIds.length > 0,
    placeholderData: keepPreviousData,
    // One request takes a bounded number of bots, so a very large Space reads in parts.
    queryFn: async () => {
      const parts: string[][] = [];
      for (let at = 0; at < botIds.length; at += ROUTINE_MENTION_BATCH_MAX)
        parts.push(botIds.slice(at, at + ROUTINE_MENTION_BATCH_MAX));
      const lists = await Promise.all(
        parts.map((ids) => queries.routines.listForMentions.call({ botIds: ids })),
      );
      return lists.flat();
    },
  });
  const online = useOnline();
  const calls = usePhoneFollowUps(bots.length > 0);
  const knownCalls = bots.length && !roster.isError ? currentPhoneCalls(calls.data, now) : null;
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const lastRuns = recent.data?.runs ?? NO_RUNS;
  const results = useResults(now, bots.length > 2 || lastRuns.length > 0, allResults);
  const routines = (automations.data ?? []).filter((entry) => botById.has(entry.botId));
  const jobs = homeJobs({
    active: active.data?.runs ?? NO_RUNS,
    recent: lastRuns,
    bots,
    groups,
    routines,
    now,
  });
  return {
    rosterDenied: denied(roster.error),
    company: { ...company, displayName },
    spaceName:
      roster.data && roster.data.spaces.length > 1
        ? displayName(roster.data.current.id, roster.data.current.name)
        : null,
    me: me.data,
    roster: roster.data,
    space: roster.data?.spaces.find(({ id }) => id === roster.data.current.id),
    calls: knownCalls,
    atWork: phoneWork(jobs.working, online && !calls.isError ? knownCalls?.live : undefined),
    spaces: roster.data?.spaces ?? NO_SPACES,
    bots,
    groups,
    botById,
    groupById: new Map(groups.map((group) => [group.id, group])),
    routines,
    results,
    /** Null where the install or the account has no card page, so nothing here may stand in for it. */
    needs:
      cardPage && cards.data && roster.data && !cards.isError && !roster.isError
        ? needsYou(cards.data)
        : null,
    // Until the jobs under way are read, one that failed may already be running again.
    jobs: active.data ? jobs : { ...jobs, failed: NO_JOBS },
    starts: homeStarts(routines, now),
    /** The bots that have ended a job at least once, whatever came of it. */
    tried: new Set(lastRuns.map((run) => run.botId)),
    cardPage,
    readings: {
      roster: readingOf(roster),
      needs: readingOf(roster, cards),
      working: readingOf(roster, active),
      calls: bots.length ? readingOf(roster, calls) : readingOf(roster),
      finished: readingOf(roster, recent),
      results: readingOf(roster, results),
      /** All that the tile of one bot says. */
      bot: readingOf(roster, active, recent, ...(cardPage ? [cards] : [])),
      automations: botIds.length > 0 ? readingOf(roster, automations) : readingOf(roster),
    },
  };
}

type BotDay = ReturnType<typeof useBotDay>;

/** No one has given it a job yet: all it does or asks is its greeting. */
export const isFirstDay = (bot: Bot, { readings, needs, jobs, tried, calls }: BotDay) =>
  !readings.bot.missing &&
  !tried.has(bot.id) &&
  !calls?.live.some((call) => call.botId === bot.id) &&
  !calls?.followUps.some((call) => call.botId === bot.id) &&
  !needs?.screens.length &&
  jobs.working.every(({ run }) => run.trigger === "created") &&
  (needs?.cards.every(isOpening) ?? true);

/**
 * Whether Home can already tell. A real request, or a stop at a screen, says at once that the bot
 * is not new. Otherwise its jobs say it, so what differs on the first day waits for them.
 */
export const knowsFirstDay = ({ readings, needs }: BotDay) =>
  readings.bot.missing !== "waiting" ||
  Boolean(needs?.screens.length) ||
  needs?.cards.every(isOpening) === false;

function denied(error: unknown) {
  const code = errorCode(error);
  return code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "NOT_FOUND";
}

export function useHome(now: Date, allResults = false) {
  const day = useBotDay(now, allResults);
  const phase = useDecisionStage(now);
  const queries = useLookQueries();
  const [bot] = day.bots;
  const calendar = useLab("calendar");
  const show =
    calendar &&
    !!bot &&
    !day.rosterDenied &&
    (day.bots.length > 1 || (knowsFirstDay(day) && !isFirstDay(bot, day)));
  const includeTomorrow = day.bots.length <= 2;
  const range = appointmentRange(now, includeTomorrow);
  const read = useQuery({
    queryKey: [...queries.calendar.range.key(), { home: range }],
    queryFn: async ({ signal }) => {
      try {
        return await queries.calendar.range.call(range, { signal });
      } catch (error) {
        // Replace the cached titles on refusal. A later network failure must not revive them.
        if (denied(error)) return null;
        throw error;
      }
    },
    ...live,
    enabled: show,
    meta: { homeAppointments: true },
  });
  const connection = useQuery({
    ...queries.meetingCalendar.status.queryOptions({
      input: bot ? { botId: bot.id, includeConnection: true } : skipToken,
    }),
    ...live,
    enabled: show && includeTomorrow,
    retry: false,
  });
  const entries = read.data;
  const reading: Reading =
    entries === null
      ? {
          old: false,
          missing: "failed",
          at: 0,
          retry: () => void read.refetch(),
        }
      : readingOf(read);
  const appointments = show
    ? {
        items: entries ? homeAppointments(entries, now) : [],
        tomorrow: entries && includeTomorrow ? homeAppointments(entries, homeMidnight(now, 1)) : [],
        external: includeTomorrow && connection.isSuccess && !!connection.data.connected,
        reading,
      }
    : null;
  // Keep the original order within each group. A reminder must never hide an active question.
  const later = (card: NonNullable<typeof day.needs>["cards"][number]) =>
    Number(phase(card) === "later");
  const needs = day.needs && {
    ...day.needs,
    cards: day.needs.cards.toSorted((a, b) => later(a) - later(b)),
  };
  return { ...day, now, needs, appointments };
}

export type HomeModel = ReturnType<typeof useHome>;
