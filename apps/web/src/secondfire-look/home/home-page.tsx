import "./home.css";
import "../look-button.css";
import type { DayLane, HomeTile } from "@secondfire/core/secondfire-home";
import { homeDay, orderedTiles } from "@secondfire/core/secondfire-home";
import { cardInDay, jobTitle } from "@secondfire/i18n/secondfire-home";
import { Fragment, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useMinute } from "../clock";
import { ANY_CHAT_PATH } from "../look-address";
import { useWindowSpaceId } from "../look-reads";
import { TileChooser } from "../tiles/tile-chooser";
import { useTilePreferences } from "../tiles/tile-preferences";
import { ComputerTile, computerActivity } from "./computer-tile";
import { DayBones, DayTile, lanesIn } from "./day-tile";
import { FewBots, NoBots } from "./few-bots";
import { useHomeAlerts } from "./home-alerts";
import { HomeHead } from "./home-head";
import type { HomeListName } from "./home-lists";
import { HomeListDialog } from "./home-lists";
import { NeedsYouTile } from "./needs-you-tile";
import type { Layout } from "./parts";
import { layoutOf, NotFresh } from "./parts";
import type { HomeModel } from "./use-home";
import { useHome } from "./use-home";
import type { Room } from "./use-room";
import { useRoom } from "./use-room";
import { AutomationsTile, FinishedTile, WorkingTile } from "./work-tiles";

/** The first page: who needs the person, who is at work, what has finished and what comes next. */
export function HomePage() {
  // Another Space is another page: nothing of the one just left may stay on screen.
  return <Home key={useWindowSpaceId()} />;
}

/** Nothing was ever made here, so the chats decide where a newcomer starts. */
const isNew = ({ roster }: HomeModel) =>
  roster !== undefined &&
  roster.firstBotDue !== false &&
  roster.current.bots.length === 0 &&
  roster.current.groups.length === 0 &&
  roster.spaces.every((space) => !space.hasContent);

export type HomeParts = {
  home: HomeModel;
  now: Date;
  layout: Layout;
  room: Room | null;
  day: DayLane[];
  onList: (list: HomeListName) => void;
};

function Home() {
  const now = useMinute();
  const home = useHome(now);
  const [page, room] = useRoom(true);
  const [params, setParams] = useSearchParams();
  const [opened, setList] = useState<HomeListName | null>(null);
  const fromBar =
    params.has("requests") && home.cardPage
      ? "requests"
      : params.has("automations")
        ? "automations"
        : params.has("computers")
          ? "computers"
          : null;
  const list = fromBar ?? opened;
  const closeList = () => {
    setList(null);
    if (!fromBar) return;
    const next = new URLSearchParams(params);
    next.delete(fromBar);
    setParams(next, { replace: true });
  };
  useHomeAlerts({ ...home, now });
  if (isNew(home)) return <Navigate to={ANY_CHAT_PATH} replace />;
  const layout = layoutOf(room);
  const day = homeDay({
    cards: home.needs?.cards ?? [],
    working: home.jobs.working,
    finished: home.jobs.finished,
    failed: home.jobs.failed,
    starts: home.starts.today,
    routines: home.routines,
    cardTitle: cardInDay,
    jobTitle,
    now,
  });
  const parts = { home, now, layout, room, day, onList: setList };
  const count = home.roster ? home.bots.length : null;
  return (
    <main ref={page} className="look-home" data-layout={layout} data-testid="look-home">
      {count === 0 ? (
        <NoBots home={home} now={now} />
      ) : count === 1 || count === 2 ? (
        <FewBots {...parts} />
      ) : home.readings.roster.missing === "failed" ? (
        <Unread home={home} now={now} onList={setList} />
      ) : (
        <ManyBots {...parts} />
      )}
      {list ? (
        <HomeListDialog
          list={list}
          home={home}
          now={now}
          day={day}
          layout={layout}
          onClose={closeList}
        />
      ) : null}
    </main>
  );
}

/** Not even the list of the bots could be read, so the page says it once. */
function Unread({ home, now, onList }: Pick<HomeParts, "home" | "now" | "onList">) {
  return (
    <>
      <HomeHead home={home} now={now} onList={onList} onFailed={null} />
      <section className="look-tile look-unread">
        <NotFresh reading={home.readings.roster} />
      </section>
    </>
  );
}

function ManyBots({ home, now, layout, day, onList }: HomeParts) {
  const { needs, jobs, starts, readings, cardPage, spaces, roster, bots } = home;
  const spaceName = spaces.length > 1 ? (roster?.current.name ?? null) : null;
  // A tile stays while it is being read, so the page does not move twice, and goes when empty.
  const has = (reading: { missing: unknown }, rows: number) => Boolean(reading.missing) || rows > 0;
  const working = has(readings.working, jobs.working.length);
  const finished = has(readings.finished, jobs.finished.length);
  const automations = has(
    readings.automations,
    starts.late.length + starts.today.length + starts.tomorrow.length + starts.later.length,
  );
  const others = Number(working) + Number(finished) + Number(automations);
  const sideBySide = layout === "wide" || layout === "full" || layout === "snug";
  const canShowComputer =
    home.needs !== null &&
    !readings.working.missing &&
    !readings.working.old &&
    jobs.working.every(({ run }) => !!run.home);

  const dayKnown = [
    ...(cardPage ? [readings.needs] : []),
    readings.working,
    readings.finished,
    readings.automations,
  ].every(({ missing }) => missing !== "waiting");
  const { settings, save } = useTilePreferences();
  const available = {
    working,
    finished,
    automations,
    computers: canShowComputer,
    day: !dayKnown || day.length > 0,
  };
  const computers = (layout === "wide" && others === 3) || computerActivity(home).count > 0;
  const visible = (tile: HomeTile) =>
    available[tile] && (settings.show?.[tile] ?? (tile !== "computers" || computers));
  const order = orderedTiles(settings).filter((id) => available[id]);
  const shown = order.filter(visible);
  const tiles = shown.length;
  const content = {
    working: <WorkingTile home={home} now={now} onAll={() => onList("working")} />,
    finished: <FinishedTile home={home} now={now} onAll={() => onList("finished")} />,
    automations: (
      <AutomationsTile
        home={home}
        now={now}
        wide={tiles === 3 && sideBySide && shown.at(-1) === "automations"}
        onAll={() => onList("automations")}
      />
    ),
    computers: <ComputerTile home={home} onAll={() => onList("computers")} />,
  };
  return (
    <>
      <HomeHead
        home={home}
        now={now}
        onList={onList}
        onFailed={cardPage ? null : () => onList("failed")}
      >
        {save && roster && (order.length || available.day) ? (
          <TileChooser
            settings={settings}
            save={save}
            order={order}
            day={available.day}
            visible={visible}
            requests={cardPage}
          />
        ) : null}
      </HomeHead>
      <div
        className="look-grid"
        data-tiles={tiles}
        data-day-hidden={available.day && !visible("day") ? "" : undefined}
        data-alone={cardPage ? undefined : ""}
        // How many bots there are decides the page, so its frame waits for them a moment.
        data-unknown={roster ? undefined : ""}
      >
        {cardPage ? (
          <NeedsYouTile
            home={home}
            needs={needs}
            onAll={() => onList("requests")}
            spaceName={spaceName}
            layout={layout}
            now={now}
            onFailed={() => onList("failed")}
          />
        ) : null}
        {shown.map((id) => (
          <Fragment key={id}>{content[id]}</Fragment>
        ))}
        {!visible("day") ? null : !dayKnown ? (
          <DayBones lanes={Math.min(lanesIn(layout), bots.length || lanesIn(layout))} />
        ) : day.length > 0 ? (
          <DayTile day={day} home={home} layout={layout} now={now} onAll={() => onList("day")} />
        ) : null}
      </div>
    </>
  );
}
