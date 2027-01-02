import { Trans } from "@lingui/react/macro";
import type { Bot, Group, RunActivityRow } from "@secondfire/contracts";
import { clockText, waitText } from "@secondfire/i18n/secondfire-home";
import { BotAvatar, cn, GroupAvatar } from "@secondfire/ui-web";
import type { CSSProperties, ReactNode } from "react";
import { useId } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../icons";
import type { HomeModel, Reading } from "./use-home";
import type { Room } from "./use-room";
import { useRoom } from "./use-room";

/** How much the page can hold side by side. */
export type Layout = "wide" | "full" | "snug" | "medium" | "narrow";

export function layoutOf(room: Room | null): Layout {
  const width = room?.width ?? 1300;
  if (width > 1600) return "wide";
  if (width > 1200) return "full";
  if (width > 1000) return "snug";
  return width > 800 ? "medium" : "narrow";
}

/** Heights in the design's points, beside the ones in home.css. */
const ROW = 46;
const NEXT_DAY = 30;

/** How many whole rows fit. Before the first measure, as many as the smallest tile holds. */
export const rowsIn = (room: Room | null, taken = 0) =>
  room ? Math.max(1, Math.floor((room.height - taken) / ROW)) : 3;

export { NEXT_DAY, ROW };

type Chats = Pick<HomeModel, "botById" | "groupById">;

/** Where a job is read: its group, or its bot's chat. */
export const chatPath = (run: Pick<RunActivityRow, "botId" | "groupId">) =>
  run.groupId ? `/app/g/${run.groupId}` : `/app/${run.botId}`;

export const chatName = (run: RunActivityRow, { botById, groupById }: Chats) =>
  run.groupId
    ? (groupById.get(run.groupId)?.name ?? run.groupName ?? run.botName)
    : (botById.get(run.botId)?.name ?? run.botName);

export function BotFace({
  bot,
  size,
  activity,
}: {
  bot: Bot | undefined;
  size: number;
  activity?: "working" | "waiting" | "finished";
}) {
  // A bot can leave the Space while its last job is still listed.
  return bot ? (
    <BotAvatar
      identity={bot.id}
      color={bot.color}
      avatarSet={bot.avatarSet}
      isPrimary={bot.isPrimary}
      status={activity === "finished" ? "completed" : bot.status}
      activity={activity === "finished" ? "idle" : activity}
      size={size}
    />
  ) : (
    <span className="look-no-face" style={{ width: size, height: size }} />
  );
}

export function ChatFace({
  run,
  chats,
  size,
  activity,
}: {
  run: Pick<RunActivityRow, "botId" | "groupId">;
  chats: Chats;
  size: number;
  activity?: "working" | "waiting" | "finished";
}) {
  const group: Group | undefined = run.groupId ? chats.groupById.get(run.groupId) : undefined;
  return group ? (
    <GroupAvatar
      members={
        activity === "finished"
          ? group.members.map((member) => ({ ...member, status: "completed" }))
          : group.members
      }
      size={size}
    />
  ) : (
    <BotFace bot={chats.botById.get(run.botId)} size={size} activity={activity} />
  );
}

/**
 * One tile. Its rows are drawn for the room it really has, so none is ever cut in half, and what
 * could not be read says so with its time instead of showing a zero.
 */
export function Tile({
  title,
  count,
  action,
  reading,
  className,
  style,
  scrollable,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  action?: ReactNode;
  reading: Reading;
  className?: string;
  style?: CSSProperties;
  scrollable?: boolean;
  children: (room: Room | null) => ReactNode;
}) {
  const id = useId();
  const [body, room] = useRoom(scrollable);
  return (
    <section className={cn("look-tile", className)} style={style} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {reading.missing ? null : (
          <>
            {count}
            {action}
          </>
        )}
      </header>
      <div ref={body} className="look-tile-body" aria-busy={reading.missing === "waiting"}>
        {reading.missing === "waiting" ? <Bones rows={rowsIn(room)} /> : null}
        {reading.missing ? null : children(room)}
      </div>
      <NotFresh reading={reading} />
    </section>
  );
}

/** Where rows will be. It shows only when the wait is long enough to notice. */
export function Bones({ rows }: { rows: number }) {
  return (
    <div className="look-bones" aria-hidden="true">
      {Array.from({ length: Math.min(rows, 6) }, (_, index) => (
        <p key={index}>
          <i />
          <span>
            <i />
            <i />
          </span>
        </p>
      ))}
    </div>
  );
}

/** What could not be read says so, with the time of what is still on screen. */
export function NotFresh({ reading }: { reading: Reading }) {
  if (reading.missing !== "failed" && !reading.old) return null;
  const time = clockText(new Date(reading.at));
  return (
    <p className="look-stale" role="status">
      <Icon name="offline" />
      <span>
        {reading.missing ? (
          <Trans>Not up to date</Trans>
        ) : (
          <Trans>Not up to date, data from {time}</Trans>
        )}
      </span>
      <button type="button" className="look-button" data-tone="open" onClick={reading.retry}>
        <Trans>Retry</Trans>
      </button>
    </p>
  );
}

/** A document symbol, separate from the preview of the actual file. */
export function PaperIcon() {
  return (
    <span className="look-paper" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/** Leave a pause between adjacent names, values and dates in the accessible name. */
export const Dot = () => (
  <i className="look-sep">
    <span className="sr-only">, </span>
  </i>
);

/** Wait for the first full minute of a measured job before saying how long it has taken. */
export function workDuration(started: string | undefined, now: Date) {
  return started && now.getTime() - Date.parse(started) >= 60_000 ? waitText(started, now) : null;
}

/** Keep numbers steady under the light, including decimals and non-Latin digits. */
export function WorkingWords({ text }: { text: string }) {
  return (
    <span className="look-shine">
      {text.split(/(\p{N}+(?:[.,:/]\p{N}+)*%?)/u).map((part, index) =>
        index % 2 ? (
          <span className="look-number" key={index}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}

export function Row({
  to,
  face,
  title,
  detail,
  end,
  action,
}: {
  to: string;
  face: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  end?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className={action ? "look-row-action" : undefined}>
      <Link className="look-row" to={to}>
        {face}
        <span className="look-row-text">
          <b>{title}</b>
          {detail !== undefined ? <span>{detail}</span> : null}
        </span>
        {end}
      </Link>
      {action}
    </li>
  );
}

export const Warning = () => <Icon name="alert" className="look-warning" />;
