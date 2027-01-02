import { Trans, useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import type { HomeStart } from "@secondfire/core/secondfire-home";
import { resultHighlights } from "@secondfire/core/secondfire-home";
import {
  clockText,
  endedText,
  jobResult,
  jobTitle,
  startText,
  waitText,
} from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { ActiveCall } from "../calls/call-row";
import { Icon } from "../icons";
import { ResultRows } from "../results/result-list";
import { VoiceWave } from "../voice-wave";
import {
  BotFace,
  ChatFace,
  chatName,
  chatPath,
  Dot,
  NEXT_DAY,
  ROW,
  Row,
  rowsIn,
  Tile,
  Warning,
  WorkingWords,
} from "./parts";
import type { HomeModel } from "./use-home";

/** A duration is available only when this job has actually started. */
export function WorkingTile({
  home,
  now,
  onAll,
}: {
  home: HomeModel;
  now: Date;
  onAll: () => void;
}) {
  const { t } = useLingui();
  const jobs = home.atWork;
  return (
    <Tile
      title={<Trans>At work now</Trans>}
      count={jobs.length > 0 ? <b>{jobs.length}</b> : null}
      reading={home.readings.working}
      action={
        <button
          type="button"
          className="look-all"
          onClick={onAll}
          aria-label={t`All jobs in progress`}
        >
          <Trans context="all the bots at work">All</Trans>
        </button>
      }
    >
      {(room) => <WorkingRows home={home} now={now} limit={rowsIn(room)} />}
    </Tile>
  );
}

export function WorkingRows({ home, now, limit }: { home: HomeModel; now: Date; limit?: number }) {
  return (
    <ul>
      {home.atWork.slice(0, limit).map((job) =>
        "callId" in job ? (
          <ActiveCall key={job.callId} call={job} home={home} />
        ) : (
          <Row
            key={job.run.runId}
            to={chatPath(job.run)}
            face={<ChatFace run={job.run} chats={home} size={26} activity="working" />}
            title={chatName(job.run, home)}
            detail={<WorkingWords text={jobTitle(job)} />}
            end={
              <span className="look-work-time">
                {job.run.home?.startedAt && Date.parse(job.run.home.startedAt) <= now.getTime() ? (
                  <time dateTime={job.run.home.startedAt}>
                    {waitText(job.run.home.startedAt, now)}
                  </time>
                ) : null}
                <VoiceWave runId={job.run.runId} />
              </span>
            }
          />
        ),
      )}
    </ul>
  );
}

export function FinishedRows({ home, now, limit }: { home: HomeModel; now: Date; limit?: number }) {
  return (
    <ul>
      {home.jobs.finished.slice(0, limit).map((job) => (
        <Row
          key={job.run.runId}
          to={chatPath(job.run)}
          face={<ChatFace run={job.run} chats={home} size={26} activity="finished" />}
          title={showReversingMarks(jobResult(job))}
          detail={
            <>
              {showReversingMarks(chatName(job.run, home))}
              <Dot />
              <time dateTime={job.run.updatedAt}>{endedText(job.run.updatedAt, now)}</time>
            </>
          }
          end={<Icon name="check" />}
        />
      ))}
    </ul>
  );
}

/** An older API still provides recent chats but no count for today. */
export function FinishedTile({
  home,
  now,
  onAll,
}: {
  home: HomeModel;
  now: Date;
  onAll: () => void;
}) {
  const { t } = useLingui();
  const completed = home.results.data;
  const { results, finished } = home.readings;
  const fallback =
    results.missing === "failed" && !finished.missing && home.jobs.finished.length > 0;
  return (
    <Tile
      title={completed ? <Trans>Jobs finished today</Trans> : <Trans>Last finished chats</Trans>}
      count={completed ? <b>{completed.today}</b> : null}
      reading={
        fallback
          ? {
              ...finished,
              old: true,
              retry: () => {
                results.retry();
                finished.retry();
              },
            }
          : completed || results.missing
            ? results
            : finished
      }
      action={
        <button
          type="button"
          className="look-all"
          aria-label={completed ? t`All jobs finished today` : t`All finished chats`}
          onClick={onAll}
        >
          <Trans context="all the finished chats">All</Trans>
        </button>
      }
    >
      {(room) =>
        completed ? (
          <ResultRows
            home={home}
            now={now}
            rows={resultHighlights(completed.items, rowsIn(room))}
          />
        ) : (
          <FinishedRows home={home} now={now} limit={rowsIn(room)} />
        )
      }
    </Tile>
  );
}

/** Opens an automation where it is edited today: beside its bot's chat. */
export const routinePath = ({ botId, routine }: { botId: string; routine: { id: string } }) =>
  `/app/${botId}?routine=${encodeURIComponent(routine.id)}`;

export function StartRow({
  start,
  home,
  now,
  late = false,
  dayKnown = false,
  detail,
}: {
  start: HomeStart;
  home: HomeModel;
  now: Date;
  late?: boolean;
  /** The title above the row already says the day. */
  dayKnown?: boolean;
  detail?: ReactNode;
}) {
  const bot = home.botById.get(start.botId);
  const at = new Date(start.at);
  const time = clockText(at);
  return (
    <Row
      to={routinePath(start)}
      face={<BotFace bot={bot} size={26} />}
      title={start.routine.name}
      detail={late ? <Trans>It should have started at {time}</Trans> : (detail ?? bot?.name)}
      end={
        late ? (
          <Warning />
        ) : (
          <time dateTime={at.toISOString()}>{dayKnown ? time : startText(at, now)}</time>
        )
      }
    />
  );
}

/** What still starts today, then tomorrow, from the times the server has already set. */
export function AutomationsTile({
  home,
  now,
  wide,
  onAll,
}: {
  home: HomeModel;
  now: Date;
  /** The tile is as wide as two, so the two days stand side by side. */
  wide: boolean;
  onAll: () => void;
}) {
  const { t } = useLingui();
  const { late, today, tomorrow, later } = home.starts;
  const next = tomorrow.length > 0 ? tomorrow : later;
  const nextTitle =
    tomorrow.length > 0 ? (
      <Trans context="automations of the next day">Tomorrow</Trans>
    ) : (
      <Trans>In the next days</Trans>
    );
  const row = (start: HomeStart) => (
    <StartRow
      key={start.routine.id}
      start={start}
      home={home}
      now={now}
      late={late.includes(start)}
      dayKnown={tomorrow.includes(start)}
    />
  );
  return (
    <Tile
      className={wide ? "look-two" : undefined}
      title={<Trans>Later today</Trans>}
      count={today.length > 0 ? <b>{today.length}</b> : null}
      reading={home.readings.automations}
      action={
        <button type="button" className="look-all" onClick={onAll} aria-label={t`All automations`}>
          <Trans>Automations</Trans>
        </button>
      }
    >
      {(room) => {
        const lateRows = late.slice(0, 1);
        const fit = rowsIn(room, lateRows.length * ROW);
        const todayRows = today.slice(0, fit);
        const taken = lateRows.length + Math.max(1, todayRows.length);
        const nextFit = wide
          ? rowsIn(room, NEXT_DAY)
          : room
            ? Math.max(0, Math.floor((room.height - taken * ROW - NEXT_DAY) / ROW))
            : 0;
        const nextRows = next.slice(0, nextFit);
        return (
          <>
            <div>
              {todayRows.length === 0 ? (
                <p className="look-quiet">
                  <Trans>Nothing else starts today.</Trans>
                </p>
              ) : null}
              <ul>
                {lateRows.map(row)}
                {todayRows.map(row)}
              </ul>
            </div>
            {nextRows.length > 0 ? (
              <div>
                <h3>{nextTitle}</h3>
                <ul>{nextRows.map(row)}</ul>
              </div>
            ) : null}
          </>
        );
      }}
    </Tile>
  );
}
