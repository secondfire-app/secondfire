import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { resultWeeks } from "@secondfire/core/secondfire-home";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { Tile } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { Icon } from "../icons";
import type { Week } from "./use-results";
import "./results.css";

function WeekBars({ weeks }: { weeks: ReturnType<typeof resultWeeks> }) {
  const { i18n, t } = useLingui();
  const dayName = new Intl.DateTimeFormat(i18n.locale, { weekday: "short", timeZone: "UTC" });
  return (
    <ul className="look-week" aria-label={t`Daily totals`}>
      {weeks.days.map(({ today, done, previous }, index) => {
        // A fixed Monday-to-Sunday interval supplies localized weekday names in every time zone.
        const day = dayName.format(new Date(Date.UTC(2024, 0, index + 1)));
        const peak = Math.max(done, previous);
        const detail = t`${ph({ day })}, this week ${ph({ done })}, last week ${ph({ previous })}`;
        return (
          <li key={day} aria-label={detail} title={detail} data-today={today || undefined}>
            <span aria-hidden="true">
              <span style={{ height: `${(100 * peak) / weeks.max}%` }}>
                {done ? <i style={{ height: `${(100 * done) / peak}%` }} /> : null}
              </span>
            </span>
            <small aria-hidden="true">{day}</small>
          </li>
        );
      })}
    </ul>
  );
}

export function WeekTile({
  home,
  onList,
  wide,
}: {
  home: HomeModel;
  onList: (list: Week) => void;
  wide: boolean;
}) {
  const weeks = home.results.data?.weeks;
  const reading = home.readings.results;
  if (!weeks) return null;
  const title = <Trans>Completed automations</Trans>;
  const previousTotal = weeks.lastWeek;
  return (
    <Tile
      className={wide ? "look-metric look-wide-metric" : "look-metric"}
      title={
        <DropdownMenu>
          <DropdownMenuTrigger className="look-week-picker">
            <Icon name="repeat" size={17} />
            {title}
            <Icon name="downSmall" size={15} />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="look-menu look-weeks" align="start">
            <DropdownMenuItem onClick={() => onList("thisWeek")}>
              <Trans>This week</Trans>
              <span>{weeks.thisWeek}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onList("lastWeek")}>
              <Trans>Last week</Trans>
              <span>{weeks.lastWeek}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
      reading={reading}
    >
      {() => (
        <>
          <p className="look-week-total">
            <button type="button" onClick={() => onList("thisWeek")}>
              <b>{weeks.thisWeek}</b>
              <span>
                <Trans context="completed automations">this week</Trans>
              </span>
            </button>
            <button type="button" onClick={() => onList("lastWeek")}>
              <Trans context="completed automations">Last week, {previousTotal}</Trans>
            </button>
          </p>
          <WeekBars weeks={weeks} />
        </>
      )}
    </Tile>
  );
}
