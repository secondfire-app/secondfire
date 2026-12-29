import { Trans } from "@lingui/react/macro";
import { orderedDay } from "@secondfire/core/secondfire-home";
import { Link } from "react-router-dom";
import { cardPath } from "../look-address";
import { minuteText, useDayStatuses } from "./day-tile";
import type { HomeParts } from "./home-page";
import { chatName, chatPath, Dot } from "./parts";
import { routinePath } from "./work-tiles";

type Schedule = Pick<HomeParts, "day" | "home" | "now">;

/** Both text views of the day send a person to the same decision, chat or automation. */
export function dayEntries({ day, home, now }: Schedule) {
  const { jobs, botById } = home;
  const runs = new Map(
    [...jobs.working, ...jobs.finished, ...jobs.failed].map(({ run }) => [run.runId, run]),
  );
  return orderedDay(day, now.getHours() * 60 + now.getMinutes()).map((mark) => {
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
    return { ...mark, to, name: run ? chatName(run, home) : botById.get(botId)?.name };
  });
}

/** Every mark, even one that could not fit a title or a lane on the timeline. */
export function DayList(schedule: Schedule) {
  const marks = dayEntries(schedule);
  const statuses = useDayStatuses();
  return (
    <ul className="look-schedule">
      {marks.map(({ id, kind, from, label, name, to }) => (
        <li key={id}>
          <Link to={to} className="look-row">
            <time>{from === null ? null : minuteText(from)}</time>
            <span className="look-row-text">
              <b>{label}</b>
              <span>
                {name}
                {statuses[kind] ? (
                  <>
                    <Dot />
                    {statuses[kind]}
                  </>
                ) : null}
                {kind === "running" ? (
                  <>
                    <Dot />
                    <Trans context="a bot">At work</Trans>
                  </>
                ) : null}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
