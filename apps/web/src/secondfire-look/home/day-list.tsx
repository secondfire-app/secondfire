import { Trans } from "@lingui/react/macro";
import type { HomeAppointment } from "@secondfire/core/secondfire-home";
import { orderedDay } from "@secondfire/core/secondfire-home";
import { minuteText } from "@secondfire/i18n/secondfire-home";
import { Link } from "react-router-dom";
import { CalendarMark } from "../appointments/appointment-lane";
import { appointmentState, appointmentWords } from "../appointments/words";
import { cardPath } from "../look-address";
import { useDayStatuses } from "./day-tile";
import type { HomeParts } from "./home-page";
import { chatName, chatPath, Dot, NotFresh } from "./parts";
import { routinePath } from "./work-tiles";

type Schedule = Pick<HomeParts, "day" | "home" | "now">;

/** Both text views of the day send a person to the same decision, chat or automation. */
export function dayEntries({ day, home, now }: Schedule) {
  const { jobs, botById } = home;
  const runs = new Map(
    [...jobs.working, ...jobs.finished, ...jobs.failed].map(({ run }) => [run.runId, run]),
  );
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const work = orderedDay(day, nowMinute).map((mark) => {
    const { id, botId, kind, routineId } = mark;
    const run = runs.get(id);
    const to =
      kind === "waiting"
        ? cardPath(id)
        : run
          ? chatPath(run)
          : routineId
            ? routinePath({ botId, routine: { id: routineId } })
            : `/app/${botId}`;
    return {
      ...mark,
      to,
      name: run ? chatName(run, home) : botById.get(botId)?.name,
      state: undefined,
      note: undefined,
      done: false,
      time: mark.from === null ? "" : minuteText(mark.from),
      order: mark.from ?? nowMinute,
    };
  });
  return [...work, ...calendarEntries(home, home.appointments?.items)].sort(
    (a, b) => a.order - b.order,
  );
}

export function calendarEntries(home: HomeParts["home"], items: readonly HomeAppointment[] = []) {
  return items.map((item) => {
    const { name, title, time, span, sideNote } = appointmentWords(item);
    return {
      id: `appointment:${item.id}`,
      kind: "appointment" as const,
      botId: undefined,
      from: item.from,
      order: item.from ?? -1,
      label: title,
      note:
        sideNote && item.note ? (
          <>
            {sideNote}
            <br />
            {item.note}
          </>
        ) : (
          (sideNote ?? item.note)
        ),
      done: item.done || item.elapsed,
      name: (
        <>
          {span}
          <Dot />
          {item.note ?? name}
        </>
      ),
      to: "/app/calendar",
      state: appointmentState(home.roster?.current.id, item.id),
      time,
    };
  });
}

/** Every mark, even one that could not fit a title or a lane on the timeline. */
export function DayList(schedule: Schedule) {
  const marks = dayEntries(schedule);
  const statuses = useDayStatuses();
  return (
    <>
      {schedule.home.appointments ? (
        <NotFresh reading={schedule.home.appointments.reading} />
      ) : null}
      <ul className="look-schedule">
        {marks.map(({ id, kind, time, label, name, to, state }) => (
          <li key={id}>
            <Link to={to} state={state} className="look-row">
              {kind === "appointment" ? <CalendarMark /> : <time>{time}</time>}
              <span className="look-row-text">
                <b>{label}</b>
                <span>
                  {name}
                  {kind !== "appointment" && statuses[kind] ? (
                    <>
                      <Dot />
                      {statuses[kind]}
                    </>
                  ) : null}
                  {kind === "running" ? (
                    <>
                      <Dot />
                      {schedule.home.progress.get(id)?.text ?? (
                        <Trans context="a bot">At work</Trans>
                      )}
                    </>
                  ) : null}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
