import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, Space } from "@secondfire/contracts";
import type { HomeJob, NeedsYou } from "@secondfire/core/secondfire-home";
import { waitsInSpace } from "@secondfire/core/secondfire-home";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useOpenSpace } from "../open-space";
import type { Layout } from "./parts";
import { BotFace, ChatFace, Tile } from "./parts";
import { RequestCard, RequestRow } from "./request";
import type { HomeModel } from "./use-home";
import type { Room } from "./use-room";
import { useRoom } from "./use-room";

/** Heights in the design's points, beside the ones in home.css. */
const REQUEST_ROW = 56;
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
}: {
  home: HomeModel;
  needs: NeedsYou<Bot> | null;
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
      count={
        count > 0 ? (
          <b className="look-amber">
            {count}
            {needs?.more ? "+" : null}
          </b>
        ) : null
      }
      action={
        needs && needs.cards.length > 0 ? (
          <Link className="look-all" to="/app/dashboard" aria-label={t`All requests`}>
            <Trans context="all the requests">All</Trans>
          </Link>
        ) : null
      }
    >
      {(room) => (
        <>
          {needs && count > 0 ? (
            <Requests
              home={home}
              needs={needs}
              spaceName={spaceName}
              // On a narrow page the tile grows with its rows, so its height says nothing.
              room={layout === "narrow" ? null : room}
              reserved={failed.length > 0 ? REQUEST_ROW : 0}
              now={now}
            />
          ) : (
            <NothingWaits home={home} />
          )}
          {failed.length > 0 ? <FailedLine failed={failed} home={home} onOpen={onFailed} /> : null}
        </>
      )}
    </Tile>
  );
}

function Requests({
  home: { botById },
  needs: { cards, screens, more },
  spaceName,
  room,
  reserved,
  now,
}: {
  home: HomeModel;
  needs: NeedsYou<Bot>;
  spaceName: string | null;
  room: Room | null;
  /** Room kept for what stays below the list. */
  reserved: number;
  now: Date;
}) {
  const [card, cardRoom] = useRoom();
  const first: DashboardCardItem | undefined = cards[0];
  // A bot stopped at a screen has no card, so it stays near the top, where it cannot be missed.
  const rows: (DashboardCardItem | Bot)[] = [...screens, ...cards.slice(1)];
  const left = room
    ? room.height - reserved - (first ? (cardRoom?.height ?? 0) + CARD_GAP : 0)
    : null;
  const fitting = (height: number) => Math.max(first ? 0 : 1, Math.floor(height / REQUEST_ROW));
  // Those left out are always counted below, even where that line takes the place of one more.
  const shown =
    left === null ? 3 : fitting(left) < rows.length ? fitting(left - MORE_LINE) : rows.length;
  const hidden = rows.slice(shown);
  const roomForMore = left === null || left - shown * REQUEST_ROW >= MORE_LINE;
  const hiddenBots = [...new Set(hidden.map((item) => ("botId" in item ? item.botId : item.id)))];
  const amount = `${hidden.length}${more ? "+" : ""}`;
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
      {rows.slice(0, shown).map((item) => (
        <li key={item.id}>
          {"botId" in item ? (
            <RequestRow card={item} bot={botById.get(item.botId)} now={now} />
          ) : (
            <ScreenRow bot={item} />
          )}
        </li>
      ))}
      {hidden.length > 0 && roomForMore ? (
        <li>
          <Link className="look-more" to="/app/dashboard">
            <span className="look-faces">
              {hiddenBots.slice(0, 5).map((id) => (
                <BotFace key={id} bot={botById.get(id)} size={18} />
              ))}
            </span>
            {hidden.length === 1 && !more ? (
              <Trans context="requests not shown">One more</Trans>
            ) : (
              <Trans context="requests not shown">{amount} more</Trans>
            )}
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

/** A bot stopped at a screen: the person takes over from its chat. */
export function ScreenRow({ bot }: { bot: Bot }) {
  return (
    <Link className="look-ask-row" to={`/app/${bot.id}`}>
      <BotFace bot={bot} size={28} activity="waiting" />
      <span className="look-row-text">
        <b>{bot.name}</b>
        <span>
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
      <BotFace bot={bots[0]} size={40} />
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
            {space.name}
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
        <span>{names}</span>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}
