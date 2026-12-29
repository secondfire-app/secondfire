import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { jobTitle } from "@secondfire/i18n/secondfire-home";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useOnline } from "../online";
import { REQUEST_ROW, ScreenRow } from "./needs-you-tile";
import { BotFace, chatPath, ROW, Tile, WorkingWords } from "./parts";
import type { HomeModel } from "./use-home";
import type { Room } from "./use-room";

// Keep the viewer and its screen helpers behind an explicit request.
const WatchJob = lazy(async () => ({ default: (await import("../computer/watch-job")).WatchJob }));

export function computerActivity({ jobs, needs, readings }: HomeModel) {
  const working = readings.working.missing || readings.working.old ? [] : jobs.working;
  const screens = needs?.screens ?? [];
  const running = working.filter(({ run }) => run.home?.computer);
  return { screens, running, count: screens.length + running.length };
}

/** Only a running job offers Watch. Requests to take control still open their guarded chat. */
export function ComputerRows({
  home,
  room,
}: {
  home: HomeModel;
  /** No limit in the complete list. */
  room?: Room | null;
}) {
  const { screens, running, count } = computerActivity(home);
  const { t } = useLingui();
  const online = useOnline();
  const [selected, watch] = useState<string | null>(null);
  const focus = useRef<string | null>(null);
  const stop = useCallback(
    (restore = false) => {
      if (restore) focus.current = selected;
      watch(null);
    },
    [selected],
  );
  const active = online && running.find((job) => job.run.runId === selected);
  if (selected !== null && !active) watch(null);
  if (!count) return null;
  if (active)
    return (
      <Suspense
        fallback={
          <button type="button" className="look-button" onClick={() => stop(true)}>
            <Trans>Cancel</Trans>
          </button>
        }
      >
        <WatchJob home={home} run={active.run} stop={stop} />
      </Suspense>
    );
  const height = room === undefined ? Infinity : (room?.height ?? 3 * ROW);
  const visible = screens.slice(0, Math.floor(height / REQUEST_ROW));
  const jobs = Math.floor((height - visible.length * REQUEST_ROW) / ROW);
  return (
    <ul>
      {visible.map((screen) => (
        <li key={screen.threadId}>
          <ScreenRow screen={screen} home={home} />
        </li>
      ))}
      {running.slice(0, jobs).map((job) => {
        const { run } = job;
        const { runId, botName: name } = run;
        return (
          <li key={runId} className="look-computer-row">
            <Link className="look-row" to={chatPath(run)}>
              <BotFace bot={home.botById.get(run.botId)} size={26} activity="working" />
              <span className="look-row-text">
                <b>{name}</b>
                <span>
                  <WorkingWords text={jobTitle(job)} />
                </span>
              </span>
            </Link>
            {online ? (
              <button
                ref={(button) => {
                  if (button && focus.current === runId) {
                    focus.current = null;
                    button.focus({ preventScroll: true });
                  }
                }}
                type="button"
                className="look-button"
                data-tone="open"
                onClick={() => watch(runId)}
                aria-label={t`Watch ${ph({ name })} at the computer`}
              >
                <Trans>Watch</Trans>
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function ComputerTile({ home, onAll }: { home: HomeModel; onAll: () => void }) {
  const { t } = useLingui();
  const { count } = computerActivity(home);
  return (
    <Tile
      title={<Trans>At the computer</Trans>}
      className="look-computers"
      count={count ? <b>{count}</b> : null}
      reading={home.readings.working}
      action={
        <button type="button" className="look-all" onClick={onAll} aria-label={t`Bot computers`}>
          <Trans context="all the bots at work">All</Trans>
        </button>
      }
    >
      {(room) =>
        count ? (
          <ComputerRows home={home} room={room} />
        ) : (
          <div className="look-computer-free">
            <BotFace
              bot={home.bots.find((bot) => bot.status === "idle") ?? home.bots[0]}
              size={34}
            />
            <b>
              <Trans>No one at the computer</Trans>
            </b>
            <span>
              <Trans>It turns on when a job needs it.</Trans>
            </span>
          </div>
        )
      }
    </Tile>
  );
}
