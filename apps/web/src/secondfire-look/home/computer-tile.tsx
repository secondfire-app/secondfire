import { Trans, useLingui } from "@lingui/react/macro";
import { jobTitle } from "@secondfire/i18n/secondfire-home";
import { ScreenRow } from "./needs-you-tile";
import { BotFace, chatPath, Row, rowsIn, Tile, WorkingWords } from "./parts";
import type { HomeModel } from "./use-home";

/** The screen itself belongs to its guarded chat. Opening Home never wakes a computer. */
export function ComputerTile({ home, onAll }: { home: HomeModel; onAll: () => void }) {
  const { t } = useLingui();
  const jobs = home.jobs.working.filter(({ run }) => run.home?.computer);
  const screens = home.needs?.screens ?? [];
  const count = screens.length + jobs.length;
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
          <ul>
            {screens.slice(0, rowsIn(room)).map((screen) => (
              <li key={screen.threadId}>
                <ScreenRow screen={screen} home={home} />
              </li>
            ))}
            {jobs.slice(0, Math.max(0, rowsIn(room) - screens.length)).map((job) => (
              <Row
                key={job.run.runId}
                to={chatPath(job.run)}
                face={
                  <BotFace bot={home.botById.get(job.run.botId)} size={26} activity="working" />
                }
                title={job.run.botName}
                detail={<WorkingWords text={jobTitle(job)} />}
                end={<Trans>Watch</Trans>}
              />
            ))}
          </ul>
        ) : (
          <div className="look-computer-free">
            <BotFace
              bot={
                home.bots.find(
                  (bot) => !home.jobs.working.some(({ run }) => run.botId === bot.id),
                ) ?? home.bots[0]
              }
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
