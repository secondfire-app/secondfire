import { OtherRequestsButton } from "../company/other-requests";
import { useDecisionStage } from "../decisions/later";
import { useBarGrowth } from "../frame/bar-preferences";
import { Icon } from "../icons";
import { OtherJobs } from "./other-jobs";
import "./few-bots.css";
import { Trans } from "@lingui/react/macro";
import type { Bot } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import { clockText, dateText } from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { useRef } from "react";
import { Link } from "react-router-dom";
import { CalendarMark } from "../appointments/appointment-lane";
import { openNewBot } from "../look-dialogs";
import { BotTile } from "./bot-tile";
import { calendarEntries, dayEntries } from "./day-list";
import { FirstSteps, useFirstSteps } from "./first-steps";
import { DataTime, Greeting } from "./home-head";
import type { HomeParts } from "./home-page";
import { spacesWaiting, WaitingSpaces } from "./needs-you-tile";
import { BotFace, NotFresh, Tile } from "./parts";
import type { HomeModel } from "./use-home";
import { isFirstDay, knowsFirstDay } from "./use-home";
import { routinePath } from "./work-tiles";

/** With one or two bots the page speaks of them, with the day beside. */
export function FewBots({ home, now, layout, room, day, onList }: HomeParts) {
  const { bots, starts, readings } = home;
  const [bot] = bots;
  const alone = bots.length === 1;
  const settled = !alone || knowsFirstDay(home);
  const first = alone && bot !== undefined && isFirstDay(bot, home);
  useBarGrowth(
    home.me?.userId,
    home.roster?.current.id,
    home.bots.length,
    settled && !first && !readings.bot.missing,
  );
  const { checklist, setup, sources } = useFirstSteps(
    alone && home.me !== undefined && !home.me.webAliasRestricted,
    bot,
    first,
  );
  const steps = settled ? checklist : null;
  const hasDay =
    !first &&
    settled &&
    (Boolean(readings.automations.missing) ||
      day.length > 0 ||
      starts.tomorrow.length > 0 ||
      !!home.appointments);
  const suggest = alone && settled && !first && !steps && !home.me?.webAliasRestricted;
  return (
    <>
      <header className="look-head look-head-few">
        <Greeting now={now}>
          {settled ? <News home={home} now={now} first={first} /> : dateText(now)}
        </Greeting>
        <p>
          <DataTime home={home} />
          {home.calls?.followUps.length ? (
            <Link to="/app?calls" className="look-callback-link">
              <Icon name="phone" size={14} />
              <Trans context="phone list">To call back</Trans> {home.calls.followUps.length}
            </Link>
          ) : null}
          <OtherRequestsButton company={home.company} open={() => onList("requests")} />
        </p>
        {settled && !first ? <NewBotButton home={home} /> : null}
      </header>
      <div
        ref={setup.panel}
        tabIndex={-1}
        className="look-few"
        data-bots={bots.length}
        data-first={first || undefined}
      >
        {bots.map((item) => (
          <BotTile
            key={item.id}
            bot={item}
            home={home}
            now={now}
            layout={layout}
            room={room}
            alone={alone}
            placed={settled}
            first={first}
            sources={sources}
            onFailed={() => onList("failed")}
            onList={onList}
          />
        ))}
        {hasDay || steps ? (
          <div className="look-side">
            {hasDay ? <SideDay home={home} day={day} now={now} /> : null}
            {suggest && bot && home.me ? <OtherJobs bot={bot} userId={home.me.userId} /> : null}
            {steps && bot ? <FirstSteps bot={bot} first={steps} brief={!first} /> : null}
          </div>
        ) : null}
      </div>
      {setup.dialog}
    </>
  );
}

/** What the greeting adds: the bot that waits, else the one at work. */
function News({
  home: { needs, jobs, bots, botById, readings, company },
  now,
  first,
}: {
  home: HomeModel;
  now: Date;
  first: boolean;
}) {
  const phase = useDecisionStage(now);
  const name = showReversingMarks(bots[0]?.name ?? "");
  if (first) return <Trans context="introduces a new bot">Here is {name}.</Trans>;
  const card = needs?.cards.find((item) => !phase(item));
  const asks = card && showReversingMarks(card.botName);
  if (card?.block.kind === "ask" && card.block.approvalEffectId)
    return <Trans>{asks} waits for your yes.</Trans>;
  const screen = needs?.screens[0];
  const waiting = asks ?? (screen && showReversingMarks(botById.get(screen.botId)?.name ?? ""));
  if (waiting) return <Trans>{waiting} waits for you.</Trans>;
  if (needs?.cards.some((item) => phase(item) === "later"))
    return <Trans>A decision for later.</Trans>;
  if (readings.bot.missing) return dateText(now);
  const working =
    jobs.working[0] && showReversingMarks(botById.get(jobs.working[0].run.botId)?.name ?? "");
  if (working) return <Trans>{working} is at work.</Trans>;
  if (!needs || company.failed || company.pending || company.links.length) return dateText(now);
  if (needs.cards.some((item) => phase(item) === "sending"))
    return <Trans context="during the undo period">Nothing waits for you.</Trans>;
  return <Trans>Nothing waits for you.</Trans>;
}

function NewBotButton({ home }: { home: HomeModel }) {
  if (!home.me || home.me.webAliasRestricted) return null;
  return (
    <button type="button" className="look-button" data-tone="page" onClick={openNewBot}>
      <Icon name="plus" />
      <Trans>New bot</Trans>
    </button>
  );
}

/** The day from top to bottom, with the line of the present in its place, then tomorrow. */
function SideDay({ home, day, now }: Pick<HomeParts, "home" | "day" | "now">) {
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const target = useRef<HTMLAnchorElement>(null);
  const appointments = home.appointments;
  const marks = dayEntries({ home, day, now });
  const tomorrow = [
    ...home.starts.tomorrow.map(({ botId, routine, at }) => {
      const start = new Date(at);
      return {
        id: routine.id,
        kind: "planned" as const,
        label: routine.name,
        botId,
        to: routinePath({ botId, routine }),
        order: start.getHours() * 60 + start.getMinutes(),
        state: undefined,
        note: undefined,
        done: false,
        time: clockText(start),
      };
    }),
    ...calendarEntries(home, home.appointments?.tomorrow),
  ].sort((a, b) => a.order - b.order);
  const phase = useDecisionStage(now);
  const isPast = (mark: (typeof marks)[number]) => (mark.from ?? nowMinute) <= nowMinute;
  const line = ({
    id,
    botId,
    time,
    label,
    kind,
    to,
    state,
    note,
    done,
  }: (typeof marks | typeof tomorrow)[number]) => (
    <DayLine
      key={id}
      to={to}
      bot={botId ? home.botById.get(botId) : undefined}
      locationState={state}
      time={time}
      title={label}
      state={kind}
      note={note}
      past={done}
      decision={
        kind === "waiting" ? phase(home.needs?.cards.find((card) => card.id === id)) : undefined
      }
    />
  );
  const time = clockText(now);
  const today = <Trans context="the day on Home">Today</Trans>;
  return (
    <Tile
      className="look-side-day"
      scrollable
      title={
        home.appointments ? (
          <Link ref={target} to="/app/calendar">
            {today}
            <Icon name="nextSmall" />
          </Link>
        ) : (
          today
        )
      }
      reading={home.readings.automations}
    >
      {() => (
        <>
          {appointments ? (
            <>
              <NotFresh
                reading={{
                  ...appointments.reading,
                  retry: () => {
                    target.current?.focus();
                    appointments.reading.retry();
                  },
                }}
              />
              {appointments.reading.missing === "waiting" ? (
                <p className="look-calendar-source" role="status">
                  <Trans>Loading appointments…</Trans>
                </p>
              ) : !appointments.reading.missing && !appointments.items.length ? (
                <Link className="look-calendar-source" to="/app/calendar">
                  <Trans>Nothing on the Secondfire calendar</Trans>
                </Link>
              ) : null}
              {appointments.external && !appointments.reading.missing ? (
                <p className="look-calendar-source">
                  <Trans>
                    Your external calendar is connected. Only Secondfire events appear here.
                  </Trans>
                </p>
              ) : null}
            </>
          ) : null}
          <ol>
            {marks.filter(isPast).map(line)}
            <li className="look-present">
              <b>
                <span className="sr-only">
                  <Trans context="the time now">Now</Trans>{" "}
                </span>
                {time}
              </b>
              <i aria-hidden="true" />
            </li>
            {marks.filter((mark) => !isPast(mark)).map(line)}
          </ol>
          {tomorrow.length > 0 ? (
            <>
              <h3>
                <Trans context="automations of the next day">Tomorrow</Trans>
              </h3>
              <ol>{tomorrow.map(line)}</ol>
            </>
          ) : null}
        </>
      )}
    </Tile>
  );
}

function DayLine({
  to,
  locationState,
  past,
  note,
  bot,
  time,
  title,
  state,
  decision,
}: {
  decision?: "sending" | "later";
  to: string;
  locationState?: unknown;
  past?: boolean;
  note?: ReactNode;
  bot: Bot | undefined;
  time: string;
  title: string;
  state: HomeParts["day"][number]["marks"][number]["kind"] | "appointment";
}) {
  const news: Record<typeof state, ReactNode> = {
    appointment: note,
    waiting:
      decision === "later" ? (
        <Trans context="a request on Home">Postponed</Trans>
      ) : decision === "sending" ? (
        <Trans>Going out shortly</Trans>
      ) : (
        <Trans context="a bot">Waits for you</Trans>
      ),
    running: <Trans context="a bot">At work</Trans>,
    failed: <Trans context="a job in the day">Did not succeed</Trans>,
    planned: <Trans context="an automation in the day">Starts by itself</Trans>,
    done: null,
    ran: null,
  };
  return (
    <li data-state={decision ?? state} data-past={past || undefined}>
      <Link to={to} state={locationState}>
        <time>{time}</time>
        {state === "appointment" ? (
          <CalendarMark />
        ) : (
          <BotFace bot={bot} size={22} activity={state === "running" ? "working" : "waiting"} />
        )}
        <span>
          <b>{title}</b>
          {news[state] ? (
            <span className={state === "running" ? "look-shine" : undefined}>{news[state]}</span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

/** A Space without bots beside others that are used. */
export function NoBots({ home, now, onList }: Pick<HomeParts, "home" | "now" | "onList">) {
  const elsewhere = home.cardPage ? [] : spacesWaiting(home.spaces, home.roster?.current.id);
  return (
    <>
      <header className="look-head look-head-few">
        <Greeting now={now}>{dateText(now)}</Greeting>
        <p>
          <DataTime home={home} />
          <OtherRequestsButton company={home.company} open={() => onList("requests")} />
        </p>
      </header>
      <section className="look-tile look-empty">
        <b>
          <Trans>No bots yet</Trans>
        </b>
        <NewBotButton home={home} />
        {elsewhere.length > 0 ? (
          <div className="look-nothing">
            <WaitingSpaces spaces={elsewhere} />
          </div>
        ) : null}
      </section>
    </>
  );
}
