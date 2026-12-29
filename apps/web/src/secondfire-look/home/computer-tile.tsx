import { Trans, useLingui } from "@lingui/react/macro";
import { jobTitle } from "@secondfire/i18n/secondfire-home";
import { REQUEST_ROW, ScreenRow } from "./needs-you-tile";
import { BotFace, chatPath, ROW, Row, Tile, WorkingWords } from "./parts";
import type { HomeModel } from "./use-home";
import type { Room } from "./use-room";

export function computerActivity({ jobs, needs, readings }: HomeModel) {
  const working = readings.working.missing || readings.working.old ? [] : jobs.working;
  const screens = needs?.screens ?? [];
  const running = working.filter(({ run }) => run.home?.computer);
  return { screens, running, count: screens.length + running.length };
}

/** The screen itself belongs to its guarded chat. Opening Home never wakes a computer. */
export function ComputerRows({
  home,
  room,
}: {
  home: HomeModel;
  /** No limit in the complete list. */
  room?: Room | null;
}) {
  const { screens, running, count } = computerActivity(home);
  if (!count) return null;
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
      {running.slice(0, jobs).map((job) => (
        <Row
          key={job.run.runId}
          to={chatPath(job.run)}
          face={<BotFace bot={home.botById.get(job.run.botId)} size={26} activity="working" />}
          title={job.run.botName}
          detail={<WorkingWords text={jobTitle(job)} />}
          end={<Trans>Watch</Trans>}
        />
      ))}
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
