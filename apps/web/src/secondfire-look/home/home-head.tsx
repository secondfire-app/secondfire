import { Plural, Trans } from "@lingui/react/macro";
import { firstName } from "@secondfire/core/secondfire-home";
import { clockText, dateText, greetingText } from "@secondfire/i18n/secondfire-home";
import { TriangleAlert, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { authClient } from "../../lib/auth/auth";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { useCreditsOut } from "../credits";
import { useOpenSettings } from "../frame/open-settings";
import { ANY_CHAT_PATH } from "../look-address";
import { useOnline } from "../online";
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
      <WifiOff aria-hidden="true" />
      <Trans>Data from {time}</Trans>
    </span>
  );
}

export function HomeHead({
  home,
  now,
  onFailed,
}: {
  home: HomeModel;
  now: Date;
  /** Set where the page has no other place for the jobs that did not succeed. */
  onFailed: (() => void) | null;
}) {
  const { needs, jobs, readings } = home;
  const credits = useCreditsOut();
  const openSettings = useOpenSettings();
  const waiting = needs?.count ?? 0;
  const working = readings.working.missing ? 0 : jobs.working.length;
  const failed = onFailed && !readings.finished.missing ? jobs.failed.length : 0;
  const more = needs?.more ? "+" : "";
  return (
    <header className="look-head">
      <Greeting now={now}>{dateText(now)}</Greeting>
      <p>
        <DataTime home={home} />
        {readings.working.missing === "waiting" ? (
          <span className="look-bones look-bones-counts" aria-hidden="true">
            <i />
            <i />
          </span>
        ) : null}
        {needs === null ? null : waiting > 0 ? (
          <Link to={needs.cards.length > 0 ? "/app/dashboard" : `/app/${needs.screens[0]?.id}`}>
            <i className="look-dot" aria-hidden="true" />
            <span>
              <b>
                {waiting}
                {more}
              </b>{" "}
              <Plural value={waiting} one="waits for you" other="wait for you" />
            </span>
          </Link>
        ) : (
          <span>
            <Trans>Nothing waits for you</Trans>
          </span>
        )}
        {working > 0 ? (
          <Link to={lastChatPath() ?? ANY_CHAT_PATH}>
            <i className="look-dot look-dot-work" aria-hidden="true" />
            <span>
              <Trans>
                <b>{working}</b> at work
              </Trans>
            </span>
          </Link>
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
            <TriangleAlert aria-hidden="true" />
            {credits.what === "plan" ? (
              <Trans>Out of AI usage</Trans>
            ) : (
              <Trans>Out of credits</Trans>
            )}
          </button>
        ) : null}
      </p>
    </header>
  );
}
