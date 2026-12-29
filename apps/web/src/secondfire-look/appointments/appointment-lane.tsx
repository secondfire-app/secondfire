import "./appointment-lane.css";
import { Trans, useLingui } from "@lingui/react/macro";
import { appointmentSlots } from "@secondfire/core/secondfire-home";
import { Link } from "react-router-dom";
import type { HomeModel } from "../home/use-home";
import { AppMark } from "../icons";
import { appointmentState, appointmentWords } from "./words";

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
  const slots = appointmentSlots(items, (24 * 60) / perHour);
  // Use the gap before the last mark when there is no room to write after it.
  const last = slots.at(-1);
  const previous = slots.at(-2);
  const turn =
    last && end - last.until < 40 ? (previous ? (previous.until + last.from) / 2 : 0) : undefined;
  const allDay = items.filter(({ from }) => from === null);
  const count = allDay.length;
  const heading = (
    <>
      <CalendarMark />
      <b>
        <Trans context="on the timeline">Appointments</Trans>
      </b>
    </>
  );
  const allDayLabel = t`All day (${count})`;
  return (
    <li className="look-appointments">
      {count && slots.length ? (
        <button type="button" className="look-who" onClick={onAll} title={allDayLabel}>
          {heading}
          <span className="look-full-day-count">
            <span className="sr-only">
              <Trans>All day</Trans>{" "}
            </span>
            {count}
          </span>
        </button>
      ) : (
        <Link to="/app/calendar" className="look-who">
          {heading}
        </Link>
      )}
      <div className="look-axis">
        {reading.missing === "failed" || reading.old ? (
          <button type="button" className="look-calendar-note" onClick={reading.retry}>
            <Trans>Load appointments again</Trans>
          </button>
        ) : reading.missing ? (
          <span className="look-calendar-note" role="status">
            <Trans>Loading appointments…</Trans>
          </span>
        ) : !items.length ? (
          <Link className="look-calendar-note" to="/app/calendar">
            <Trans>Open Calendar to add an appointment</Trans>
          </Link>
        ) : null}
        {count && !slots.length ? (
          <button className="look-calendar-note" type="button" onClick={onAll}>
            {count === 1 ? <Trans>All day</Trans> : allDayLabel}
          </button>
        ) : null}
        {slots.map(({ from, until, count, first, done }, index) => {
          const before = turn !== undefined && first === last?.first;
          const left = before ? Math.max(at(turn), 0) : at(from);
          const next = slots[index + 1];
          const stop = turn !== undefined && next === last ? turn : (next?.from ?? end);
          const right = until < nowMinute ? Math.min(stop, nowMinute) : stop;
          const room = Math.max(at(right) - left, 0.001);
          const within = (value: number) => offset((100 * value) / room);
          const bar = { left: within(at(from) - left), width: within(at(until) - at(from)) };
          const words = before
            ? { right: within(at(right) - at(from)) }
            : { left: within(at(until) - left) };
          const { title, span } = appointmentWords(first);
          const label = count === 1 ? title : t`${count} appointments`;
          const spoken = count === 1 ? [span, title, first.note].filter(Boolean).join(", ") : label;
          const position = {
            left: offset(left),
            width: offset(room),
          };
          const contents = (
            <>
              <i className="look-mark" style={bar} />
              <span className="look-name" data-left={before || undefined} style={words}>
                <b>{label}</b>
                {count === 1 && first.note && !before ? <span>{first.note}</span> : null}
              </span>
            </>
          );
          const props = {
            className: "look-appointment",
            "data-kind": done ? "done" : "planned",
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
