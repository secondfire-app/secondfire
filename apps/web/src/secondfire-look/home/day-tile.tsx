import { AppointmentLane } from "../appointments/appointment-lane";
import { Icon } from "../icons";
import "./day.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@secondfire/contracts";
import { portraitValue, showReversingMarks } from "@secondfire/core";
import type { DayLane, DayMark } from "@secondfire/core/secondfire-home";
import { dayHours } from "@secondfire/core/secondfire-home";
import { clockText, hourText, minuteText } from "@secondfire/i18n/secondfire-home";
import { resolvePersonaColorDef } from "@secondfire/secondfire-brand/bot-colors";
import type { CSSProperties } from "react";
import { useId, useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useLab } from "../../lib/use-lab";
import type { Layout } from "./parts";
import { BotFace, NotFresh, workDuration } from "./parts";
import type { HomeModel } from "./use-home";
import { useRoom } from "./use-room";

/** Lets a sheet paint with the colour of a bot. */
export const botColor = (bot: Bot | undefined) =>
  ({
    "--bot": resolvePersonaColorDef(bot?.id ?? "", bot && portraitValue(bot)).hex,
  }) as CSSProperties;

const percent = (value: number) => `${value.toFixed(3)}%`;

export const lanesIn = (layout: Layout) => (layout === "wide" ? 8 : 5);

/** Today bot by bot, along the hours, with what is still to come beyond the line of the present. */
export function DayTile({
  day,
  home,
  layout,
  now,
  onAll,
}: {
  onAll: () => void;
  day: readonly DayLane[];
  home: HomeModel;
  layout: Layout;
  now: Date;
}) {
  const { t } = useLingui();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const calendar = useLab("calendar");
  const { appointments } = home;
  const lanes = day.slice(0, lanesIn(layout) - Number(Boolean(appointments)));
  const starts = new Map(home.jobs.working.map(({ run }) => [run.runId, run.home?.startedAt]));
  const { firstHour, lastHour } = dayHours(lanes, now, appointments?.items);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const at = (minute: number) =>
    ((minute / 60 - firstHour) / Math.max(1, lastHour - firstHour)) * 100;
  const tight = layout !== "wide" && layout !== "full";
  const hours = Array.from({ length: lastHour - firstHour }, (_, index) => firstHour + index);
  // The number of hours grows too, for example after a job that started at midnight.
  const [measureAxis, axis] = useRoom();
  const perHour = axis ? Math.max(1, axis.width / hours.length) : 100;
  const stride = Math.max(layout === "narrow" ? 2 : 1, Math.ceil(55 / perHour));
  const besideTime = Math.max(tight ? 45 : 26, (48 * 60) / perHour);
  const tile = useRef<HTMLElement>(null);
  // At either edge the badge moves inward while the line stays on the minute.
  // Measure after layout so localized ticks can return as soon as they fit.
  useLayoutEffect(() => {
    const root = tile.current;
    const badge = root?.querySelector(".look-now b")?.getBoundingClientRect();
    if (!root || !badge?.width) return;
    const ticks = root.querySelectorAll<HTMLElement>(".look-hours .look-axis > span");
    const covered = Array.from(ticks, (tick) => {
      const { left, right } = tick.getBoundingClientRect();
      return left < badge.right + 4 && right > badge.left - 4;
    });
    ticks.forEach((tick, index) => {
      tick.style.visibility = covered[index] ? "hidden" : "";
    });
  });
  const title = <Trans context="the day on Home">Today</Trans>;
  return (
    <section ref={tile} className="look-tile look-day" aria-labelledby={id}>
      <div className="look-hours">
        <h2 ref={heading} tabIndex={-1} id={id}>
          {calendar ? (
            <Link to="/app/calendar">
              {title}
              <Icon name="downSmall" />
            </Link>
          ) : (
            title
          )}
          <button
            type="button"
            className="look-day-list"
            aria-label={t`Today's schedule`}
            title={t`Today's schedule`}
            onClick={onAll}
          >
            <Icon name="list" />
          </button>
        </h2>
        <div ref={measureAxis} className="look-axis" aria-hidden="true">
          {hours.map((hour, index) =>
            // The line of the present carries its own time, so the hours near it step aside.
            Math.abs(hour * 60 - nowMinute) < besideTime || index % stride !== 0 ? null : (
              <span
                key={hour}
                data-first={index === 0 || undefined}
                style={{ left: percent(at(hour * 60)) }}
              >
                {hourText(hour)}
              </span>
            ),
          )}
        </div>
      </div>
      <ul>
        {appointments ? (
          <AppointmentLane
            {...appointments}
            nowMinute={nowMinute}
            end={lastHour * 60}
            spaceId={home.roster?.current.id}
            at={at}
            perHour={perHour}
            onAll={onAll}
          />
        ) : null}
        {lanes.map(({ botId, marks }) => {
          const bot = home.botById.get(botId);
          const name = bot && showReversingMarks(bot.name);
          const active = marks.find(({ kind }) => kind === "running");
          const duration = active && workDuration(starts.get(active.id), now);
          return (
            <li key={botId} style={botColor(bot)}>
              {bot ? (
                <Link className="look-who" to={`/app/${bot.id}`}>
                  <BotFace bot={bot} size={20} />
                  <b title={name}>{name}</b>
                </Link>
              ) : (
                <span />
              )}
              <Lane
                marks={marks}
                elapsed={duration ? t`for ${duration}` : null}
                nowMinute={nowMinute}
                at={at}
                start={firstHour * 60}
                end={lastHour * 60}
                least={Math.max(tight ? 70 : 45, (72 * 60) / perHour)}
              />
            </li>
          );
        })}
      </ul>
      <div className="look-veil" aria-hidden="true">
        <div className="look-axis">
          <i className="look-future" style={{ left: percent(at(nowMinute)) }} />
          {hours.map((hour) => (
            <i key={hour} className="look-tick" style={{ left: percent(at(hour * 60)) }} />
          ))}
        </div>
      </div>
      {appointments?.reading.old ? (
        <NotFresh
          reading={{
            ...appointments.reading,
            retry: () => {
              heading.current?.focus();
              appointments.reading.retry();
            },
          }}
        />
      ) : null}
      <div className="look-now" aria-hidden="true">
        <div
          className="look-axis"
          style={{ "--look-time": percent(at(nowMinute)) } as CSSProperties}
        >
          <i />
          <b>{clockText(now)}</b>
        </div>
      </div>
    </section>
  );
}

/** Where the day will be, so the tiles above it do not move when it comes. */
export function DayBones({ lanes }: { lanes: number }) {
  return (
    <section className="look-tile look-day look-bones" aria-hidden="true">
      <div className="look-hours">
        <h2>
          <Trans context="the day on Home">Today</Trans>
        </h2>
      </div>
      <ul>
        {Array.from({ length: lanes }, (_, index) => (
          <li key={index}>
            <span className="look-who">
              <i />
              <i />
            </span>
            <i />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a mark says on hover when its name has no room beside it. */
const markTitle = ({ label, from }: DayMark, status: string | null) => {
  const name = from === null ? label : `${minuteText(from)} ${label}`;
  return status ? `${name}, ${status}` : name;
};

export function useDayStatuses(): Partial<Record<DayMark["kind"], string>> {
  const { t } = useLingui();
  return {
    waiting: t({ message: "waits for you", context: "a bot in the day" }),
    failed: t({ message: "did not succeed", context: "a job in the day" }),
  };
}

/** One bot's day. Only an observed time span can make a wider bar. */
function Lane({
  marks,
  elapsed,
  nowMinute,
  at,
  start: axisStart,
  end,
  least,
}: {
  marks: readonly DayMark[];
  elapsed: string | null;
  nowMinute: number;
  at: (minute: number) => number;
  /** The first and the last minute the axis shows. */
  start: number;
  end: number;
  /** The minutes of room a name needs before it can be read. */
  least: number;
}) {
  const statuses = useDayStatuses();
  const open = marks.find(({ kind }) => kind === "waiting" || kind === "running");
  const openFrom = open ? (open.from ?? 0) : null;
  const firstPlanned = marks.find(({ kind }) => kind === "planned")?.from ?? end;
  return (
    <div className="look-axis">
      {marks.map((mark, index) => {
        const { id, kind, label, from } = mark;
        const status = kind === "running" ? elapsed : (statuses[kind] ?? null);
        if (mark === open) {
          const room = firstPlanned - nowMinute;
          const right = percent(100 - at(nowMinute));
          const hidden = room < least;
          return (
            <span
              key={id}
              data-kind={kind}
              data-open={from === null || undefined}
              title={markTitle(mark, status)}
            >
              <i
                className="look-mark"
                style={
                  from === null && kind === "running"
                    ? { right }
                    : { left: percent(at(from ?? axisStart)), right }
                }
              />
              <Name
                label={label}
                status={status}
                // The bar already has the colour of what waits, so its name comes first.
                brief={room < least * 2}
                time={from}
                style={{
                  left: percent(at(nowMinute)),
                  maxWidth: percent(at(nowMinute + room) - at(nowMinute)),
                }}
                hidden={hidden}
              />
            </span>
          );
        }
        const start = from ?? 0;
        const following = marks
          .slice(index + 1)
          .find((item) => item.from !== null && item !== open);
        const next = following?.since ?? following?.from ?? end;
        const covered = openFrom !== null && start >= openFrom && start <= nowMinute;
        const limit =
          start < nowMinute
            ? Math.min(next, openFrom !== null && openFrom > start ? openFrom : nowMinute)
            : next;
        const room = limit - start;
        // Near the end of the day there is room only on the left.
        const onLeft = kind === "planned" && room < least && !open && start - nowMinute > least;
        // A job that failed never shows its name alone, or it would read as done.
        const needed = kind === "failed" ? least * 2 : least;
        // An earlier result can stay beside its bar until the next span begins.
        const hidden = covered || (room < needed && !onLeft);
        return (
          <span
            key={id}
            data-kind={kind}
            data-span={mark.since !== undefined ? "" : undefined}
            title={markTitle(mark, status)}
          >
            <i
              className="look-mark"
              style={{
                left: percent(at(mark.since ?? start)),
                width: mark.since !== undefined ? percent(at(start) - at(mark.since)) : undefined,
              }}
            />
            <Name
              label={label}
              status={status}
              time={from}
              style={
                onLeft
                  ? {
                      right: percent(100 - at(start)),
                      maxWidth: percent(at(start) - at(nowMinute)),
                    }
                  : { left: percent(at(start)), maxWidth: percent(at(limit) - at(start)) }
              }
              left={onLeft}
              hidden={hidden}
            />
          </span>
        );
      })}
    </div>
  );
}

function Name({
  label,
  status,
  brief = false,
  time,
  style,
  left = false,
  hidden,
}: {
  label: string;
  status: string | null;
  /** Room for the name alone. */
  brief?: boolean;
  time: number | null;
  style: CSSProperties;
  left?: boolean;
  /** Too little room to read it here. A screen reader still says it. */
  hidden: boolean;
}) {
  return (
    <span
      className={hidden ? "sr-only" : "look-name"}
      data-left={left || undefined}
      style={hidden ? undefined : style}
    >
      <b>{label}</b>
      {status ? <span className={brief ? "sr-only" : undefined}>{status}</span> : null}
      {time === null ? null : <time className="sr-only">{minuteText(time)}</time>}
    </span>
  );
}
