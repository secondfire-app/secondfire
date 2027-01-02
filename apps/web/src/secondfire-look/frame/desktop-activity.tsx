import { useLingui } from "@lingui/react/macro";
import { useLatestGate } from "@secondfire/chat-ui/hooks";
import type {
  DashboardCardItem,
  DashboardListOutput,
  DesktopActivity,
  DesktopActivityBridge,
  DesktopReport,
  Me,
  RunActivityRow,
  SpaceBot,
  SpaceNavigation,
} from "@secondfire/contracts";
import { DESKTOP_ACTIVITY_JOBS, DESKTOP_ACTIVITY_REQUESTS } from "@secondfire/contracts";
import { cutWholeMarks, showReversingMarks } from "@secondfire/core";
import { homeJobs, needsYou } from "@secondfire/core/secondfire-home";
import { cardSubject, cardTitle } from "@secondfire/i18n/secondfire-home";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { desktopBridge } from "../../lib/platform/desktop";
import { useQueryUserId } from "../../lib/query/query";
import { useEventListener } from "../../lib/use-event-listener";
import { useLab } from "../../lib/use-lab";
import { useSnoozeClock } from "../../pages/shell/sidebar/use-snooze-clock";
import { chatName, chatPath } from "../home/parts";
import { cardPath } from "../look-address";
import { cardsQuery, rosterQuery, useLookQueries, useWindowSpaceId } from "../look-reads";
import { useOpenSpace } from "../open-space";
import { recentBots, unreadChats } from "./desktop-roster";
import { followFreshReads } from "./fresh-reads";

type Round = ReturnType<typeof followFreshReads> & { number: number };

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
  const cardPage = useLab("dashboard");
  const activeQuery = queries.runs.list.queryOptions({ input: { filter: "active", home: true } });
  // These keep the reads going. What they hold may be older than the round: `reads` tells.
  useQuery(queries.me.queryOptions());
  useQuery(rosterQuery(queries));
  useQuery(activeQuery);
  useQuery({ ...cardsQuery(queries), enabled: cardPage });
  const reads = useRef<Round | null>(null);
  const meKey = queries.me.queryOptions().queryKey;
  const rosterKey = rosterQuery(queries).queryKey;
  const cardsKey = cardsQuery(queries).queryKey;
  const openSpace = useOpenSpace();
  /** What each row opens: a page of this Space, or a bot of any. */
  const paths = useRef(new Map<string, { path: string; spaceId?: string }>());
  const icons = useRef(new Map<string, Promise<string | undefined>>());
  const sent = useRef<string | null>(null);
  const turns = useLatestGate();
  const [drawing, redraw] = useReducer((n: number) => n + 1, 0);

  const open = useEffectEvent((target: string) => {
    const found = paths.current.get(target);
    if (found?.spaceId) void openSpace(found.spaceId, found.path);
    else if (found) void navigate(found.path);
  });
  const forget = useEffectEvent(() => {
    reads.current?.stop();
    reads.current = null;
    sent.current = null;
    paths.current.clear();
    icons.current = new Map();
    return bestEffort("clear desktop activity", bridge.begin());
  });
  /** Empties the Mac app, and only then asks for what it will show, unless the server is failing. */
  const startOver = useEffectEvent(async (ask: boolean) => {
    const isLatest = turns.begin();
    const round = await forget();
    if (round === undefined || round < 0 || !isLatest()) return;
    const fresh = followFreshReads(
      [meKey, rosterKey, activeQuery.queryKey, ...(cardPage ? [cardsKey] : [])],
      { changed: redraw, failed: () => void startOver(false) },
    );
    reads.current = { ...fresh, number: round };
    if (ask) fresh.readAll();
  });
  /** The network or the person is back: one more try for what the server did not answer. */
  const catchUp = () => {
    if (document.hidden) return;
    if (reads.current) reads.current.readMissing();
    else void startOver(true);
  };
  useEventListener(window, "online", catchUp);
  useEventListener(window, "focus", catchUp);
  useEventListener(document, "visibilitychange", catchUp);
  useEffect(() => bridge.onOpen(open), [bridge]);
  useEffect(() => desktopBridge()?.tray?.onOpenBot((id) => open(`bot:${id}`)), []);
  useEffect(() => bridge.onRead(() => void startOver(true)), [bridge]);
  useEffect(() => void startOver(true), [userId, spaceId, cardPage]);
  useEffect(() => () => void forget(), [bridge]);

  const me = reads.current?.get<Me>(meKey);
  const roster = reads.current?.get<SpaceNavigation>(rosterKey);
  const active = reads.current?.get<{ runs: RunActivityRow[] }>(activeQuery.queryKey);
  const cards = reads.current?.get<DashboardListOutput>(cardsKey);
  const now = useSnoozeClock(
    roster?.spaces.flatMap(({ bots, groups }) => [...bots, ...groups]) ?? [],
  );
  const home = pathname === "/app" && !params.has("requests");

  useEffect(() => {
    const round = reads.current?.number;
    // All of it shows together, or nothing does. The account says whether there are requests, and
    // whose the answers are.
    if (round === undefined || !me || !roster || !active || (cardPage && !cards)) return;
    if (me.userId !== userId) return;
    if (spaceId && roster.current.id !== spaceId) return;
    let cancelled = false;
    const previous = icons.current;
    const next = new Map<string, Promise<string | undefined>>();
    const { bots, groups } = roster.current;
    const botById = new Map(bots.map((bot) => [bot.id, bot]));
    const chats = { botById, groupById: new Map(groups.map((group) => [group.id, group])) };
    const working = homeJobs({
      active: active.runs,
      recent: [],
      bots,
      groups,
      routines: [],
      now: new Date(),
    }).working.slice(0, DESKTOP_ACTIVITY_JOBS);
    const needs = cards ? needsYou(cards) : null;
    const requests = (needs?.cards ?? []).slice(0, DESKTOP_ACTIVITY_REQUESTS);
    const recent = recentBots(roster.spaces, now);
    const spaceName = roster.spaces.find(({ id }) => id === roster.current.id)?.name ?? "";
    const targets: typeof paths.current = new Map([["all", { path: "/app?requests" }]]);
    for (const card of requests) targets.set(`request:${card.id}`, { path: cardPath(card.id) });
    for (const { run } of working) targets.set(`job:${run.runId}`, { path: chatPath(run) });
    for (const bot of recent)
      targets.set(`bot:${bot.id}`, { path: `/app/${bot.id}`, spaceId: bot.spaceId });
    const count = needs?.count ?? 0;
    // The number is that of every request, not only of those listed.
    const all = t`All requests (${count})`;
    const onScreen = params.get("card") ?? (home ? requests[0]?.id : undefined);
    void bestEffort(
      "describe desktop activity",
      (async () => {
        const artwork = await import("../../lib/platform/notification-icon.js");
        const icon = async (bot: SpaceBot | undefined) =>
          bot && artwork.trayIcon(bot, previous, next, () => !cancelled && redraw());
        const activity: DesktopActivity = {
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
        const report: DesktopReport = {
          round,
          unread: unreadChats(roster.spaces, now),
          bots: await Promise.all(
            recent.map(async (bot) => ({
              id: bot.id,
              name: bot.name,
              unread: bot.unread,
              icon: await icon(bot),
            })),
          ),
          activity,
        };
        if (cancelled) return;
        paths.current = targets;
        const snapshot = JSON.stringify(report);
        if (sent.current === snapshot) return;
        sent.current = snapshot;
        if (!(await bridge.set(report)) && sent.current === snapshot) sent.current = null;
      })().catch((error: unknown) => {
        // What could not be redrawn does not stay, and the next answer tries again.
        if (!cancelled) void startOver(false);
        throw error;
      }),
    );
    icons.current = next;
    return () => {
      cancelled = true;
    };
  }, [
    bridge,
    drawing,
    roster,
    active,
    cards,
    me,
    userId,
    cardPage,
    now,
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
  if (card.block.kind !== "ask") return "";
  // The title comes with its marks shown, so the text is compared the same way.
  if (showReversingMarks(card.block.text).trim() === cardTitle(card).trim()) return "";
  return card.block.text;
}

/**
 * One readable line within the contract's length, with the marks that reverse text shown, cut
 * between characters and never inside one or inside a code.
 */
function cut(text: string) {
  const line = showReversingMarks(text)
    .replace(/\p{Cs}/gu, "\uFFFD")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length <= 200) return line;
  let kept = "";
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (kept.length + segment.length > 199) break;
    kept += segment;
  }
  return `${cutWholeMarks(line, kept.length)}…`;
}
