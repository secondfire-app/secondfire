import "./appointment-lane.css";
import { Trans, useLingui } from "@lingui/react/macro";
import { appointmentSlots, coversDay } from "@secondfire/core/secondfire-home";
import { minuteText } from "@secondfire/i18n/secondfire-home";
import { useRef } from "react";
import { Link } from "react-router-dom";
import type { HomeModel } from "../home/use-home";
import { AppMark } from "../icons";
import { appointmentState, appointmentWords, laterTime } from "./words";

export function CalendarMark() {
  return (
    <i className="look-calendar-mark">
      <AppMark name="calendar" />
    </i>
  );
}

const offset = (percent: number) => `${percent.toFixed(3)}%`;

export function AppointmentLane({
  reading,
  items,
  spaceId,
  at,
  end,
  nowMinute,
  perHour,
  onAll,
}: NonNullable<HomeModel["appointments"]> & {
  spaceId: string | undefined;
  at: (minute: number) => number;
  end: number;
  nowMinute: number;
  perHour: number;
  onAll: () => void;
}) {
  const { t } = useLingui();
  const lane = useRef<HTMLLIElement>(null);
  const labelMinutes = (68 * 60) / perHour;
  const groupMinutes = (122 * 60) / perHour;
  const slots = appointmentSlots(items, labelMinutes, end);
  // A label can move to the left of its mark to avoid the clock line or the edge.
  const turns = slots.map(({ from, until, count }, index) => {
    const limit = Math.min(slots[index + 1]?.from ?? end, until < nowMinute ? nowMinute : end);
    const wanted = count > 1 ? groupMinutes : labelMinutes;
    if (limit - until >= wanted) return undefined;
    const previous = slots[index - 1];
    if (!previous) return at(from - wanted) >= 0 ? 0 : undefined;
    return from - previous.until >= 2 * labelMinutes ? (previous.until + from) / 2 : undefined;
  });
  const allDay = items.filter(coversDay);
  const count = allDay.length;
  const partial = allDay.some(({ from, until }) => from !== null && (from !== 0 || until !== 1440));
  const allDayLabel = partial
    ? `+${count}`
    : t({ message: `${count} all day`, context: "all-day appointments" });
  const single = count === 1 ? allDay[0] : undefined;
  const covering = single && single.from !== null ? appointmentWords(single) : null;
  const allDayDetails = covering
    ? [allDayLabel, covering.title, covering.span].join(", ")
    : undefined;
  const heading = (
    <>
      <CalendarMark />
      <b>
        <Trans context="on the timeline">Appointments</Trans>
        {count && slots.length ? <span className="look-full-day-count">{allDayLabel}</span> : null}
      </b>
    </>
  );
  return (
    <li ref={lane} tabIndex={-1} className="look-appointments">
      {count && slots.length ? (
        <button
          type="button"
          className="look-who"
          onClick={onAll}
          title={allDayDetails ?? allDayLabel}
          aria-label={covering ? [covering.name, allDayDetails].join(", ") : undefined}
        >
          {heading}
        </button>
      ) : (
        <Link to="/app/calendar" className="look-who">
          {heading}
        </Link>
      )}
      <div className="look-axis">
        {reading.missing === "failed" ? (
          <button
            type="button"
            className="look-calendar-note"
            onClick={() => {
              lane.current?.focus();
              reading.retry();
            }}
          >
            <Trans>Load appointments again</Trans>
          </button>
        ) : reading.missing ? (
          <span className="look-calendar-note" role="status">
            <Trans>Loading appointments…</Trans>
          </span>
        ) : !items.length ? (
          <Link className="look-calendar-note" to="/app/calendar">
            <Trans>Nothing on the Secondfire calendar</Trans>
          </Link>
        ) : null}
        {count && !slots.length ? (
          <button
            className="look-calendar-note"
            type="button"
            onClick={onAll}
            aria-label={allDayDetails}
            title={allDayDetails}
          >
            {covering ? (
              <>
                <b>{covering.title}</b> {covering.span}
              </>
            ) : (
              allDayLabel
            )}
          </button>
        ) : null}
        {slots.map(({ from, until, count, first, past, laterEnd }, index) => {
          const turn = turns[index];
          const before = turn !== undefined;
          const left = before ? Math.max(at(turn), 0) : at(from);
          const stop = turns[index + 1] ?? slots[index + 1]?.from ?? end;
          const right = until + labelMinutes <= nowMinute ? Math.min(stop, nowMinute) : stop;
          const room = Math.max(at(right) - left, 0.001);
          const within = (value: number) => offset((100 * value) / room);
          const bar = { left: within(at(from) - left), width: within(at(until) - at(from)) };
          const inside = !before && right - until < labelMinutes && until - from >= labelMinutes;
          const words = before
            ? { right: within(at(right) - at(from)) }
            : { left: inside ? "0" : `max(6px, ${within(at(until) - left)})` };
          const { title, span } = appointmentWords(first);
          const label = count === 1 ? title : t`${count} appointments`;
          const available = before ? from - turn : right - (inside ? from : until);
          const compact = count > 1 && available < groupMinutes;
          const finish = laterEnd ? laterTime(laterEnd) : minuteText(until);
          const interval = from === until ? minuteText(from) : `${minuteText(from)} – ${finish}`;
          const spoken =
            count === 1
              ? [span, title, first.note].filter(Boolean).join(", ")
              : `${interval}, ${label}`;
          const position = {
            left: offset(left),
            width: offset(room),
          };
          const contents = (
            <>
              <i className="look-mark" style={bar} />
              <span className="look-name" data-left={before || undefined} style={words}>
                <b>
                  {compact
                    ? t({ message: `${count} events`, context: "short appointment group" })
                    : label}
                </b>
                {count === 1 && first.note && !before ? <span>{first.note}</span> : null}
              </span>
            </>
          );
          const props = {
            className: "look-appointment",
            "data-kind": past ? "done" : "planned",
            "data-span": true,
            style: position,
            title: spoken,
            "aria-label": spoken,
          };
          return count > 1 ? (
            <button key={first.id} type="button" {...props} onClick={onAll}>
              {contents}
            </button>
          ) : (
            <Link
              key={first.id}
              {...props}
              to="/app/calendar"
              state={appointmentState(spaceId, first.id)}
            >
              {contents}
            </Link>
          );
        })}
      </div>
    </li>
  );
}
