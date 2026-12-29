import { useLingui } from "@lingui/react/macro";
import type { Bot, DesktopActivity, DesktopActivityBridge } from "@secondfire/contracts";
import { DESKTOP_ACTIVITY_JOBS, DESKTOP_ACTIVITY_REQUESTS } from "@secondfire/contracts";
import { homeJobs, needsYou } from "@secondfire/core/secondfire-home";
import { cardSubject, cardTitle } from "@secondfire/i18n/secondfire-home";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { desktopBridge } from "../lib/platform/desktop";
import { useLab } from "../lib/use-lab";
import { chatName, chatPath } from "./home/parts";
import { cardPath } from "./look-address";
import { cardsQuery, rosterQuery, useLookQueries } from "./look-reads";

/** Tells the Mac app what to show in its menu bar and around the camera housing. */
export function DesktopActivityReport() {
  const activity = desktopBridge()?.activity;
  return activity ? <Report bridge={activity} /> : null;
}

function Report({ bridge }: { bridge: DesktopActivityBridge }) {
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const queries = useLookQueries();
  const cardPage = useLab("dashboard");
  const roster = useQuery(rosterQuery(queries));
  const cards = useQuery({ ...cardsQuery(queries), enabled: cardPage });
  const active = useQuery(
    queries.runs.list.queryOptions({ input: { filter: "active", home: true } }),
  );
  const paths = useRef(new Map<string, string>());
  const icons = useRef(new Map<string, Promise<string | undefined>>());
  const sent = useRef<string | null>(null);
  const [round, again] = useReducer((n: number) => n + 1, 0);

  const open = useEffectEvent((target: string) => {
    const path = paths.current.get(target);
    if (path) void navigate(path);
  });
  const read = useEffectEvent(() => {
    sent.current = null;
    for (const query of [roster, cards, active]) if (query.data !== undefined) void query.refetch();
    again();
  });
  useEffect(() => bridge.onOpen(open), [bridge]);
  useEffect(() => bridge.onRead(read), [bridge]);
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

  useEffect(() => {
    // Nothing is said until something is read, so a slow start does not read as "nothing".
    if (!roster.data || (!needs && !jobs)) return;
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
    void bestEffort(
      "describe desktop activity",
      (async () => {
        const artwork = await import("../lib/platform/notification-icon.js");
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
          },
          waiting: count,
          requests: await Promise.all(
            requests.map(async (card) => ({
              id: card.id,
              title: cut(cardTitle(card)),
              detail: cut(cardSubject(card.block)?.title ?? card.botName),
              from: cut(spaceName ? t`From the ${spaceName} Space` : ""),
              icon: await icon(botById.get(card.botId)),
            })),
          ),
          working: await Promise.all(
            working.map(async ({ run }) => ({
              id: run.runId,
              name: cut(chatName(run, chats)),
              detail: cut(run.promptSnippet),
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
      })(),
    );
    icons.current = next;
    return () => {
      cancelled = true;
    };
  }, [bridge, round, roster.data, cards.data, cards.isError, active.data, cardPage, i18n.locale]);
  return null;
}

const cut = (text: string) => (text.length > 200 ? `${text.slice(0, 199)}…` : text);
