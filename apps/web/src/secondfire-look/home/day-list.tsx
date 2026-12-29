import { Trans } from "@lingui/react/macro";
import { orderedDay } from "@secondfire/core/secondfire-home";
import { Link } from "react-router-dom";
import { cardPath } from "../look-address";
import { minuteText, useDayStatuses } from "./day-tile";
import type { HomeParts } from "./home-page";
import { chatName, chatPath, Dot } from "./parts";
import { routinePath } from "./work-tiles";

/** Every mark, even one that could not fit a title or a lane on the timeline. */
export function DayList({ day, home, now }: Pick<HomeParts, "day" | "home" | "now">) {
  const { jobs, botById } = home;
  const runs = new Map(
    [...jobs.working, ...jobs.finished, ...jobs.failed].map(({ run }) => [run.runId, run]),
  );
  const marks = orderedDay(day, now.getHours() * 60 + now.getMinutes());
  const statuses = useDayStatuses();
  return (
    <ul className="look-schedule">
      {marks.map(({ id, botId, kind, from, label, routineId }) => {
        const run = runs.get(id);
        const to =
          kind === "waiting"
            ? cardPath(id)
            : run
              ? chatPath(run)
              : routineId
                ? routinePath({ botId, routine: { id: routineId } })
                : `/app/${botId}`;
        return (
          <li key={id}>
            <Link to={to} className="look-row">
              <time>{from === null ? null : minuteText(from)}</time>
              <span className="look-row-text">
                <b>{label}</b>
                <span>
                  {run ? chatName(run, home) : botById.get(botId)?.name}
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
        );
      })}
    </ul>
  );
}
