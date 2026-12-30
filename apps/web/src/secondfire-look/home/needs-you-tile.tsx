import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { DashboardCardItem, Space } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import type { HomeJob, NeedsYou, ScreenRequest } from "@secondfire/core/secondfire-home";
import { waitsInSpace } from "@secondfire/core/secondfire-home";
import { Link } from "react-router-dom";
import { Icon } from "../icons";
import { useOpenSpace } from "../open-space";
import type { Layout } from "./parts";
import { BotFace, ChatFace, chatPath, Dot, Tile } from "./parts";
import { RequestCard, RequestRow, requestView } from "./request";
import type { HomeModel } from "./use-home";
import type { Room } from "./use-room";
import { useRoom } from "./use-room";

/** Heights in the design's points, beside the ones in home.css. */
export const REQUEST_ROW = 56;
const CARD_GAP = 5;
const MORE_LINE = 28;

/** The other Spaces where a bot waits for this person. What it asks shows once they are there. */
export const spacesWaiting = (spaces: readonly Space[], currentId: string | undefined) =>
  spaces.filter((space) => space.id !== currentId && waitsInSpace(space));

/** The request to read first, then as many as fit, and always a way to the rest. */
export function NeedsYouTile({
  home,
  needs,
  spaceName,
  layout,
  now,
  onFailed,
  onAll,
}: {
  onAll: () => void;
  home: HomeModel;
  needs: NeedsYou | null;
  spaceName: string | null;
  layout: Layout;
  now: Date;
  onFailed: () => void;
}) {
  const { t } = useLingui();
  const failed = home.jobs.failed;
  const count = needs?.count ?? 0;
  return (
    <Tile
      className="look-needs"
      title={<Trans context="cards waiting for the person">Needs you</Trans>}
      reading={home.readings.needs}
      count={count > 0 ? <b className="look-amber">{count}</b> : null}
      action={
        count > 0 ? (
          <button className="look-all" type="button" onClick={onAll} aria-label={t`All requests`}>
            <Trans context="all the requests">All</Trans>
          </button>
        ) : null
      }
    >
      {(room) => (
        <>
          {needs && count > 0 ? (
            <Requests
              home={home}
              onAll={onAll}
              needs={needs}
              spaceName={spaceName}
              // On a narrow page the tile grows with its rows, so its height says nothing.
              room={layout === "narrow" ? null : room}
              reserved={failed.length > 0 ? REQUEST_ROW : 0}
              now={now}
            />
          ) : needs ? (
            <NothingWaits home={home} />
          ) : null}
          {failed.length > 0 ? <FailedLine failed={failed} home={home} onOpen={onFailed} /> : null}
        </>
      )}
    </Tile>
  );
}

function Requests({
  home,
  onAll,
  needs: { cards, screens },
  spaceName,
  room,
  reserved,
  now,
}: {
  home: HomeModel;
  needs: NeedsYou;
  onAll: () => void;
  spaceName: string | null;
  room: Room | null;
  /** Room kept for what stays below the list. */
  reserved: number;
  now: Date;
}) {
  const { botById } = home;
  const [card, cardRoom] = useRoom();
  const first: DashboardCardItem | undefined = cards[0];
  // A bot stopped at a screen has no card, so it stays near the top, where it cannot be missed.
  const rows: (DashboardCardItem | ScreenRequest)[] = [...screens, ...cards.slice(1)];
  const left = room
    ? room.height - reserved - (first ? (cardRoom?.height ?? 0) + CARD_GAP : 0)
    : null;
  const fitting = (height: number) => Math.max(first ? 0 : 1, Math.floor(height / REQUEST_ROW));
  // Those left out are always counted below, even where that line takes the place of one more.
  const shown =
    left === null ? 3 : fitting(left) < rows.length ? fitting(left - MORE_LINE) : rows.length;
  const hidden = rows.slice(shown);
  const roomForMore = left === null || left - shown * REQUEST_ROW >= MORE_LINE;
  const hiddenBots = [...new Set(hidden.map((item) => item.botId))];
  const amount = hidden.length;
  return (
    <ul className="look-asks">
      {first ? (
        <li ref={card}>
          <RequestCard
            card={first}
            bot={botById.get(first.botId)}
            now={now}
            spaceName={spaceName}
          />
        </li>
      ) : null}
      <RequestRows rows={rows.slice(0, shown)} home={home} now={now} />
      {hidden.length > 0 && roomForMore ? (
        <li>
          <button type="button" className="look-more" onClick={onAll}>
            <span className="look-faces">
              {hiddenBots.slice(0, 5).map((id) => (
                <BotFace key={id} bot={botById.get(id)} size={18} />
              ))}
            </span>
            {hidden.length === 1 ? (
              <Trans context="requests not shown">One more</Trans>
            ) : (
              <Trans context="requests not shown">{amount} more</Trans>
            )}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** Each decision opens that card. Each screen opens the chat that requested help. */
export function RequestRows({
  rows,
  home,
  now,
  layout,
}: {
  rows: (DashboardCardItem | ScreenRequest)[];
  /** The complete list also includes the cards already open on Home. */
  layout?: Layout;
  home: HomeModel;
  now: Date;
}) {
  const expanded = (card: DashboardCardItem) => {
    if (!layout) return;
    const many = home.bots.length > 2;
    const first = home.needs?.cards.find((other) => many || other.botId === card.botId);
    if (card !== first) return;
    return requestView(home.bots.length === 1, layout);
  };
  return rows.map((item) =>
    "block" in item ? (
      <li key={item.id}>
        <RequestRow
          card={item}
          bot={home.botById.get(item.botId)}
          now={now}
          expanded={expanded(item)}
        />
      </li>
    ) : (
      <li key={`screen:${item.threadId}:${item.botId}`}>
        <ScreenRow screen={item} home={home} />
      </li>
    ),
  );
}

export function ScreenRow({ screen, home }: { screen: ScreenRequest; home: HomeModel }) {
  const bot = home.botById.get(screen.botId);
  const group = screen.groupId ? home.groupById.get(screen.groupId) : undefined;
  return (
    <Link className="look-ask-row" to={chatPath(screen)}>
      <BotFace bot={bot} size={28} activity="waiting" />
      <span className="look-row-text">
        <b>{bot && showReversingMarks(bot.name)}</b>
        <span>
          {group ? (
            <>
              {showReversingMarks(group.name)}
              <Dot />
            </>
          ) : null}
          <Trans>Needs you at its computer</Trans>
        </span>
      </span>
    </Link>
  );
}

function NothingWaits({ home }: { home: HomeModel }) {
  const { bots, jobs, roster, spaces } = home;
  const elsewhere = spacesWaiting(spaces, roster?.current.id);
  return (
    <div className="look-nothing">
      <BotFace bot={bots[0]} size={56} activity="finished" />
      <b>
        <Trans>Nothing to confirm</Trans>
      </b>
      {elsewhere.length > 0 ? (
        <WaitingSpaces spaces={elsewhere} />
      ) : jobs.working.length > 0 ? (
        <span>
          <Trans>The bots carry on by themselves.</Trans>
        </span>
      ) : null}
    </div>
  );
}

export function WaitingSpaces({ spaces }: { spaces: readonly Space[] }) {
  const openSpace = useOpenSpace();
  return (
    <>
      <span>
        <Trans>Someone waits for you in</Trans>
      </span>
      <span className="look-elsewhere">
        {spaces.map((space) => (
          <button
            key={space.id}
            type="button"
            className="look-button"
            data-tone="open"
            onClick={() => openSpace(space.id)}
          >
            <i className="look-dot" aria-hidden="true" />
            {showReversingMarks(space.name)}
          </button>
        ))}
      </span>
    </>
  );
}

/** Jobs that did not succeed today. Nothing to decide there, so no amber and no part in the count. */
export function FailedLine({
  failed,
  home,
  onOpen,
}: {
  failed: readonly HomeJob[];
  home: HomeModel;
  onOpen: () => void;
}) {
  const names = [...new Set(failed.map(({ run }) => run.botName))].join(", ");
  return (
    <button type="button" className="look-ask-row look-failed-line" onClick={onOpen}>
      <span className="look-faces">
        {failed.slice(0, 2).map(({ run }) => (
          <ChatFace key={run.runId} run={run} chats={home} size={22} />
        ))}
      </span>
      <span className="look-row-text">
        <b>
          <Plural
            value={failed.length}
            one="A job did not succeed today"
            other="# jobs did not succeed today"
          />
        </b>
        <span>{showReversingMarks(names)}</span>
      </span>
      <Icon name="nextSmall" />
    </button>
  );
}
