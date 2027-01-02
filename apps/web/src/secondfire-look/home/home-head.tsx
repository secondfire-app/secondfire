import { Plural, Trans } from "@lingui/react/macro";
import { firstName } from "@secondfire/core/secondfire-home";
import { clockText, dateText, greetingText, minuteText } from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { authClient } from "../../lib/auth/auth";
import { CompanyStatus } from "../company/other-requests";
import { useCreditsOut } from "../credits";
import { useOpenSettings } from "../frame/open-settings";
import { Icon } from "../icons";
import { useOnline } from "../online";
import type { HomeParts } from "./home-page";
import type { HomeModel } from "./use-home";

/** The greeting, then what matters most. */
export function Greeting({ now, children }: { now: Date; children: ReactNode }) {
  const name = firstName(authClient.useSession().data?.user.name ?? "");
  return (
    <h1>
      {greetingText(now, name)} <span>{children}</span>
    </h1>
  );
}

/** Without a network the page keeps what it last read, and says from when. */
export function DataTime({ home }: { home: HomeModel }) {
  const online = useOnline();
  const read = Object.values(home.readings).filter(({ missing }) => !missing);
  if (online || read.length === 0) return null;
  const time = clockText(new Date(Math.min(...read.map(({ at }) => at))));
  return (
    <span className="look-data-time">
      <Icon name="offline" />
      <Trans>Data from {time}</Trans>
    </span>
  );
}

export function HomeHead({
  home,
  now,
  onFailed,
  onList,
  children,
}: {
  children?: ReactNode;
  onList: HomeParts["onList"];
  home: HomeModel;
  now: Date;
  /** Set where the page has no other place for the jobs that did not succeed. */
  onFailed: (() => void) | null;
}) {
  const { needs, jobs, readings } = home;
  const credits = useCreditsOut();
  const openSettings = useOpenSettings();
  const waiting = (needs?.count ?? 0) + home.company.links.length;
  const minute = now.getHours() * 60 + now.getMinutes();
  const next = home.appointments?.items.find(
    (item) => item.from !== null && item.from > minute && !item.done,
  );
  const time = next?.from ? minuteText(next.from) : null;
  const finished = home.results.data?.today;
  const working = readings.working.missing ? 0 : home.atWork.length;
  const failed = onFailed && !readings.finished.missing ? jobs.failed.length : 0;
  return (
    <header className="look-head">
      <Greeting now={now}>
        {time ? <Trans>Next in the Secondfire calendar at {time}.</Trans> : dateText(now)}
      </Greeting>
      <p>
        <DataTime home={home} />
        {readings.working.missing === "waiting" ? (
          <span className="look-bones look-bones-counts" aria-hidden="true">
            <i />
            <i />
          </span>
        ) : null}
        {home.company.pending || home.company.failed ? (
          <CompanyStatus company={home.company} />
        ) : needs === null ? null : waiting > 0 ? (
          <button type="button" onClick={() => onList("requests")}>
            <i className="look-dot" aria-hidden="true" />
            <span>
              <b>{waiting}</b> <Plural value={waiting} one="waits for you" other="wait for you" />
            </span>
          </button>
        ) : (
          <span>
            <Trans>Nothing waits for you</Trans>
          </span>
        )}
        {working > 0 ? (
          <button type="button" onClick={() => onList("working")}>
            <i className="look-dot look-dot-work" aria-hidden="true" />
            <span>
              <Trans>
                <b>{working}</b> at work
              </Trans>
            </span>
          </button>
        ) : null}
        {finished !== undefined ? (
          <button type="button" data-finished="" onClick={() => onList("finished")}>
            <span>
              <b>{finished}</b>{" "}
              <Plural value={finished} one="finished today" other="finished today" />
            </span>
          </button>
        ) : null}
        {failed > 0 ? (
          <button type="button" onClick={onFailed ?? undefined}>
            <span>
              <b>{failed}</b>{" "}
              <Plural
                value={failed}
                one="job did not succeed today"
                other="jobs did not succeed today"
              />
            </span>
          </button>
        ) : null}
        {credits?.canAdd ? (
          <button
            type="button"
            className="look-credits-out"
            onClick={() => openSettings("billing")}
          >
            <Icon name="alert" />
            {credits.what === "plan" ? (
              <Trans>Out of AI usage</Trans>
            ) : (
              <Trans>Out of credits</Trans>
            )}
          </button>
        ) : null}
      </p>
      {children}
    </header>
  );
}
