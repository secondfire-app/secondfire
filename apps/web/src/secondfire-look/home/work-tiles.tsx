import { Trans, useLingui } from "@lingui/react/macro";
import type { HomeStart } from "@secondfire/core/secondfire-home";
import { activityPreview } from "@secondfire/i18n/activity";
import { clockText, endedText, minutesText, startText } from "@secondfire/i18n/secondfire-home";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { ANY_CHAT_PATH } from "../look-address";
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
} from "./parts";
import type { HomeModel } from "./use-home";

/** Who is at work, on what, and for how long where the app knows it. */
export function WorkingTile({ home, now }: { home: HomeModel; now: Date }) {
  const { t } = useLingui();
  const jobs = home.jobs.working;
  return (
    <Tile
      title={<Trans>At work now</Trans>}
      count={jobs.length > 0 ? <b>{jobs.length}</b> : null}
      reading={home.readings.working}
      action={
        <Link
          className="look-all"
          to={lastChatPath() ?? ANY_CHAT_PATH}
          aria-label={t`All, in the chats`}
        >
          <Trans context="all the bots at work">All</Trans>
        </Link>
      }
    >
      {(room) => (
        <ul>
          {jobs.slice(0, rowsIn(room)).map(({ run, routine, startedAt }) => (
            <Row
              key={run.runId}
              to={chatPath(run)}
              face={<ChatFace run={run} chats={home} size={26} activity="working" />}
              title={chatName(run, home)}
              detail={routine?.name ?? activityPreview(run)}
              working
              end={
                startedAt === null ? null : (
                  <time>
                    {minutesText(Math.max(0, Math.floor((now.getTime() - startedAt) / 60_000)))}
                  </time>
                )
              }
            />
          ))}
        </ul>
      )}
    </Tile>
  );
}

export function FinishedRows({ home, now, limit }: { home: HomeModel; now: Date; limit?: number }) {
  return (
    <ul>
      {home.jobs.finished.slice(0, limit).map((run) => (
        <Row
          key={run.runId}
          to={chatPath(run)}
          face={<ChatFace run={run} chats={home} size={26} />}
          title={activityPreview(run)}
          detail={
            <>
              {chatName(run, home)}
              <Dot />
              <time dateTime={run.updatedAt}>{endedText(run.updatedAt, now)}</time>
            </>
          }
          end={<Check aria-hidden="true" />}
        />
      ))}
    </ul>
  );
}

/** The last job each chat finished. The app does not keep a total for the day, so none is shown. */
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
  return (
    <Tile
      title={<Trans>Last finished chats</Trans>}
      reading={home.readings.finished}
      action={
        <button
          type="button"
          className="look-all"
          aria-label={t`All finished chats`}
          onClick={onAll}
        >
          <Trans context="all the finished chats">All</Trans>
        </button>
      }
    >
      {(room) => <FinishedRows home={home} now={now} limit={rowsIn(room)} />}
    </Tile>
  );
}

/** Opens an automation where it is edited today: beside its bot's chat. */
export const routinePath = ({ botId, routine }: Pick<HomeStart, "botId" | "routine">) =>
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
