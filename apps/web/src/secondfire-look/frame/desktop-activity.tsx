import { useLingui } from "@lingui/react/macro";
import type {
  Bot,
  DashboardCardItem,
  DesktopActivity,
  DesktopActivityBridge,
} from "@secondfire/contracts";
import { DESKTOP_ACTIVITY_JOBS, DESKTOP_ACTIVITY_REQUESTS } from "@secondfire/contracts";
import { homeJobs, needsYou } from "@secondfire/core/secondfire-home";
import { cardSubject, cardTitle } from "@secondfire/i18n/secondfire-home";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { desktopBridge } from "../../lib/platform/desktop";
import { useQueryUserId } from "../../lib/query/query";
import { useLab } from "../../lib/use-lab";
import { chatName, chatPath } from "../home/parts";
import { cardPath } from "../look-address";
import { cardsQuery, rosterQuery, useLookQueries, useWindowSpaceId } from "../look-reads";

/** Tells the Mac app what to show in its menu bar and around the camera housing. */
export function DesktopActivityReport() {
  const activity = desktopBridge()?.activity;
  return activity ? <Report bridge={activity} /> : null;
}

function Report({ bridge }: { bridge: DesktopActivityBridge }) {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queries = useLookQueries();
  const userId = useQueryUserId();
  const spaceId = useWindowSpaceId();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const me = useQuery(queries.me.queryOptions());
  const cardPage = useLab("dashboard");
  const roster = useQuery(rosterQuery(queries));
  const cards = useQuery({ ...cardsQuery(queries), enabled: cardPage });
  const active = useQuery(
    queries.runs.list.queryOptions({ input: { filter: "active", home: true } }),
  );
  const paths = useRef(new Map<string, string>());
  const icons = useRef(new Map<string, Promise<string | undefined>>());
  const sent = useRef<string | null>(null);
  /** Only what was read from this moment on is shown: older may be another account's or stale. */
  const since = useRef(0);
  const [round, again] = useReducer((n: number) => n + 1, 0);

  const open = useEffectEvent((target: string) => {
    const path = paths.current.get(target);
    if (path) void navigate(path);
  });
  const forget = () => {
    sent.current = null;
    paths.current.clear();
    icons.current = new Map();
    void bestEffort("clear desktop activity", bridge.set(null));
  };
  const startOver = useEffectEvent(() => {
    since.current = Date.now();
    forget();
    for (const query of [me, roster, active, ...(cardPage ? [cards] : [])]) void query.refetch();
    again();
  });
  useEffect(() => bridge.onOpen(open), [bridge]);
  useEffect(() => bridge.onRead(() => startOver()), [bridge]);
  // The mark in the menu bar empties before anything is asked for the Space or account now open.
  useEffect(() => startOver(), [userId, spaceId]);
  useEffect(
    () => () => {
      sent.current = null;
      void bestEffort("clear desktop activity", bridge.set(null));
    },
    [bridge],
  );

  const needs = cardPage && cards.data && !cards.isError ? needsYou(cards.data) : null;
  const space = roster.data?.spaces.find(({ id }) => id === roster.data.current.id);
  const bots = roster.data?.current.bots ?? [];
  const groups = roster.data?.current.groups ?? [];
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const chats = { botById, groupById: new Map(groups.map((group) => [group.id, group])) };
  const jobs =
    roster.data && active.data
      ? homeJobs({
          active: active.data.runs,
          recent: [],
          bots,
          groups,
          routines: [],
          now: new Date(),
        }).working
      : null;

  const reads = [me, roster, active, ...(cardPage ? [cards] : [])];
  const ready = () =>
    reads.every((query) => !query.isError && query.dataUpdatedAt >= since.current) &&
    (!spaceId || roster.data?.current.id === spaceId);
  const failed = reads.some((query) => query.isError);
  const home = pathname === "/app" && !params.has("requests");

  useEffect(() => {
    // Nothing is said until everything is read, so a slow start does not read as "nothing".
    if (!roster.data || !jobs || !ready()) {
      if (failed && sent.current !== null) forget();
      return;
    }
    let cancelled = false;
    const previous = icons.current;
    const next = new Map<string, Promise<string | undefined>>();
    const spaceName = space?.name ?? "";
    const requests = (needs?.cards ?? []).slice(0, DESKTOP_ACTIVITY_REQUESTS);
    const working = (jobs ?? []).slice(0, DESKTOP_ACTIVITY_JOBS);
    const targets = new Map<string, string>([["all", "/app?requests"]]);
    for (const card of requests) targets.set(`request:${card.id}`, cardPath(card.id));
    for (const { run } of working) targets.set(`job:${run.runId}`, chatPath(run));
    const count = needs?.count ?? 0;
    // The number is that of every request, not only of those listed.
    const all = t`All requests (${count})`;
    const onScreen = params.get("card") ?? (home ? requests[0]?.id : undefined);
    void bestEffort(
      "describe desktop activity",
      (async () => {
        const artwork = await import("../../lib/platform/notification-icon.js");
        const icon = async (bot: Bot | undefined) =>
          bot && artwork.trayIcon(bot, previous, next, () => !cancelled && again());
        const message: DesktopActivity = {
          labels: {
            needsYou: t({ message: "Needs you", context: "cards waiting for the person" }),
            all,
            working: t`Working now`,
            open: t`Open`,
            notNow: t`Not now`,
            close: t`Close`,
            showInNotch: t`Show activity in the notch`,
            openApp: t`Open Secondfire`,
            quit: t`Quit`,
            minutes: t`min`,
          },
          waiting: count,
          quiet: !home,
          ...(onScreen && { shown: onScreen }),
          requests: await Promise.all(
            requests.map(async (card) => ({
              id: card.id,
              title: cut(cardTitle(card)),
              bot: cut(card.botName),
              detail: cut(inBox(card)),
              from: cut(spaceName ? t`From the ${spaceName} Space` : ""),
              since: Date.parse(card.createdAt),
              icon: await icon(botById.get(card.botId)),
            })),
          ),
          working: await Promise.all(
            working.map(async ({ run }) => ({
              id: run.runId,
              name: cut(chatName(run, chats)),
              detail: cut(run.promptSnippet),
              ...(run.home?.startedAt && { since: Date.parse(run.home.startedAt) }),
              icon: await icon(botById.get(run.botId)),
            })),
          ),
        };
        if (cancelled) return;
        paths.current = targets;
        const snapshot = JSON.stringify(message);
        if (sent.current === snapshot) return;
        sent.current = snapshot;
        await bridge.set(message);
      })().catch((error: unknown) => {
        // What could not be redrawn does not stay, and the next change tries again.
        if (!cancelled) forget();
        throw error;
      }),
    );
    icons.current = next;
    return () => {
      cancelled = true;
    };
  }, [
    bridge,
    round,
    roster.data,
    cards.data,
    active.data,
    failed,
    me.data,
    cardPage,
    pathname,
    params,
    i18n.locale,
  ]);
  return null;
}

/**
 * What the card's box says: the subject, or what a plain question asks when the headline does
 * not already say it all.
 */
function inBox(card: DashboardCardItem) {
  const subject = cardSubject(card.block)?.title;
  if (subject) return subject;
  if (card.block.kind !== "ask" || card.block.text.trim() === cardTitle(card).trim()) return "";
  return card.block.text;
}

/** One readable line within the contract's length, cut between characters and never inside one. */
function cut(text: string) {
  const line = text
    .replace(/\p{Cs}/gu, "\uFFFD")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= 200) return line;
  let kept = "";
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (kept.length + segment.length > 199) break;
    kept += segment;
  }
  return `${kept}…`;
}
