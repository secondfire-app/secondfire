import { useBarGrowth } from "../frame/bar-preferences";
import { Icon } from "../icons";
import { OtherJobs } from "./other-jobs";
import "./few-bots.css";
import { Trans } from "@lingui/react/macro";
import type { Bot } from "@secondfire/contracts";
import { clockText, dateText } from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { openNewBot } from "../look-dialogs";
import { BotTile, isFirstDay, knowsFirstDay } from "./bot-tile";
import { dayEntries } from "./day-list";
import { FirstSteps, useFirstSteps } from "./first-steps";
import { DataTime, Greeting } from "./home-head";
import type { HomeParts } from "./home-page";
import { spacesWaiting, WaitingSpaces } from "./needs-you-tile";
import { BotFace, Tile } from "./parts";
import type { HomeModel } from "./use-home";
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
    (Boolean(readings.automations.missing) || day.length > 0 || starts.tomorrow.length > 0);
  const suggest = alone && settled && !first && !steps && !home.me?.webAliasRestricted;
  return (
    <>
      <header className="look-head look-head-few">
        <Greeting now={now}>
          {settled ? <News home={home} now={now} first={first} /> : dateText(now)}
        </Greeting>
        <p>
          <DataTime home={home} />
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
  home: { needs, jobs, bots, botById, readings },
  now,
  first,
}: {
  home: HomeModel;
  now: Date;
  first: boolean;
}) {
  const name = bots[0]?.name;
  if (first) return <Trans context="introduces a new bot">Here is {name}.</Trans>;
  const card = needs?.cards[0];
  const asks = card?.botName;
  if (card?.block.kind === "ask" && card.block.approvalEffectId)
    return <Trans>{asks} waits for your yes.</Trans>;
  const screen = needs?.screens[0];
  const waiting = asks ?? (screen && botById.get(screen.botId)?.name);
  if (waiting) return <Trans>{waiting} waits for you.</Trans>;
  if (readings.bot.missing) return dateText(now);
  const working = jobs.working[0] && botById.get(jobs.working[0].run.botId)?.name;
  if (working) return <Trans>{working} is at work.</Trans>;
  return needs ? <Trans>Nothing waits for you.</Trans> : dateText(now);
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
  const marks = dayEntries({ home, day, now });
  const isPast = (mark: (typeof marks)[number]) => (mark.from ?? nowMinute) <= nowMinute;
  const line = ({ id, botId, from, label, kind, to }: (typeof marks)[number]) => (
    <DayLine
      key={id}
      to={to}
      bot={home.botById.get(botId)}
      time={from === null ? "" : clockText(new Date(2000, 0, 1, 0, from))}
      title={label}
      state={kind}
    />
  );
  const time = clockText(now);
  return (
    <Tile
      className="look-side-day"
      scrollable
      title={<Trans context="the day on Home">Today</Trans>}
      reading={home.readings.automations}
    >
      {() => (
        <>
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
          {home.starts.tomorrow.length > 0 ? (
            <>
              <h3>
                <Trans context="automations of the next day">Tomorrow</Trans>
              </h3>
              <ol>
                {home.starts.tomorrow.slice(0, 4).map(({ botId, routine, at }) => (
                  <DayLine
                    key={routine.id}
                    to={routinePath({ botId, routine })}
                    bot={home.botById.get(botId)}
                    time={clockText(new Date(at))}
                    title={routine.name}
                    state="planned"
                  />
                ))}
              </ol>
            </>
          ) : null}
        </>
      )}
    </Tile>
  );
}

function DayLine({
  to,
  bot,
  time,
  title,
  state,
}: {
  to: string;
  bot: Bot | undefined;
  time: string;
  title: string;
  state: HomeParts["day"][number]["marks"][number]["kind"];
}) {
  const news: Record<typeof state, ReactNode> = {
    waiting: <Trans context="a bot">Waits for you</Trans>,
    running: <Trans context="a bot">At work</Trans>,
    failed: <Trans context="a job in the day">Did not succeed</Trans>,
    planned: <Trans context="an automation in the day">Starts by itself</Trans>,
    done: null,
    ran: null,
  };
  return (
    <li data-state={state}>
      <Link to={to}>
        <time>{time}</time>
        <BotFace bot={bot} size={22} activity={state === "running" ? "working" : "waiting"} />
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
export function NoBots({ home, now }: Pick<HomeParts, "home" | "now">) {
  const elsewhere = spacesWaiting(home.spaces, home.roster?.current.id);
  return (
    <>
      <header className="look-head look-head-few">
        <Greeting now={now}>{dateText(now)}</Greeting>
        <p>
          <DataTime home={home} />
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
