import "./home.css";
import { MailEditor } from "../decisions/revise";
import { requestPreview } from "./request-words";
import "../look-button.css";
import { Trans } from "@lingui/react/macro";
import { useMinute } from "@secondfire/chat-ui/hooks";
import type { DayLane, HomeTile } from "@secondfire/core/secondfire-home";
import {
  homeDay,
  orderedTiles,
  resultTileSettings,
  showAllTiles,
} from "@secondfire/core/secondfire-home";
import { cardInDay, jobTitle } from "@secondfire/i18n/secondfire-home";
import { Fragment, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { CallTile } from "../calls/call-tile";
import { ANY_CHAT_PATH } from "../look-address";
import { useWindowSpaceId } from "../look-reads";
import { WeekTile } from "../results/week-tile";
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
import { Bones, layoutOf, NotFresh } from "./parts";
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
  const [page, room] = useRoom(true);
  const [params, setParams] = useSearchParams();
  const [opened, setList] = useState<HomeListName | null>(null);
  const home = useHome(now, opened === "finished");
  const fromBar =
    params.has("requests") && home.cardPage
      ? "requests"
      : params.has("automations")
        ? "automations"
        : params.has("computers")
          ? "computers"
          : params.has("calls")
            ? "calls"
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
    cardTitle: (item) => requestPreview(item, cardInDay(item)),
    jobTitle,
    now,
  });
  const parts = { home, now, layout, room, day, onList: setList };
  const count = home.roster ? home.bots.length : null;
  const small = (home.company.size ?? count ?? 0) <= 2;
  return (
    <main ref={page} className="look-home" data-layout={layout} data-testid="look-home">
      <MailEditor now={now} cards={home.needs?.cards}>
        {count === 0 ? (
          <NoBots home={home} now={now} onList={setList} />
        ) : count !== null && small ? (
          <FewBots {...parts} />
        ) : home.readings.roster.missing === "failed" ? (
          <Unread home={home} now={now} onList={setList} />
        ) : (
          <ManyBots {...parts} covered={list !== null} />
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
      </MailEditor>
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

function ManyBots({ home, now, layout, day, onList, covered }: HomeParts & { covered: boolean }) {
  const { needs, jobs, starts, readings, cardPage, spaceName, roster, bots } = home;
  // A tile stays while it is being read, so the page does not move twice, and goes when empty.
  const has = (reading: { missing: unknown }, rows: number) => Boolean(reading.missing) || rows > 0;
  const working = has(readings.working, home.atWork.length);
  const results = home.results.data;
  const finished = results
    ? (results.today ?? 0) > 0
    : has(readings.results, 0) || has(readings.finished, jobs.finished.length);
  const chart = Boolean(results?.weeks && (results.weeks.thisWeek || results.weeks.lastWeek));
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
  const { settings: choice, save, waiting } = useTilePreferences();
  const settings = resultTileSettings(choice, chart);
  const customize = useRef<HTMLButtonElement>(null);
  const [changing, setChanging] = useState(false);
  const filled = {
    working,
    finished,
    automations,
    companyNumber: chart,
    computers: canShowComputer && computerActivity(home).count > 0,
    callBack: Boolean(home.calls?.followUps.length),
    // The calendar lane also owns its loading, stale and retry states.
    day: !dayKnown || day.length > 0 || Boolean(home.appointments),
  };
  const enabled = (tile: HomeTile) => !waiting && settings.show?.[tile] !== false;
  const order = orderedTiles(settings).filter(
    (id) =>
      (id !== "companyNumber" || !!results?.weeks) &&
      (id !== "computers" || canShowComputer) &&
      (id !== "callBack" || Boolean(home.calls)),
  );
  const shown = order.filter(
    (id) =>
      enabled(id) && (filled[id] || (id === "computers" && layout === "wide" && others === 3)),
  );
  const customized = order.some((id) => choice.order?.includes(id) || choice.show?.[id] != null);
  const omitted = !customized && layout !== "wide" ? shown.splice(4) : [];
  const tiles = shown.length;
  const lastWide =
    ((tiles === 3 || tiles === 5 || tiles === 1) && sideBySide) ||
    (tiles === 4 && layout === "wide");
  const showDay = enabled("day") && filled.day;
  const restore =
    !cardPage &&
    !tiles &&
    !showDay &&
    !waiting &&
    save &&
    [...order, "day" as const].some((id) => !enabled(id));
  const content = {
    working: <WorkingTile home={home} now={now} onAll={() => onList("working")} />,
    finished: <FinishedTile home={home} now={now} onAll={() => onList("finished")} />,
    automations: (
      <AutomationsTile
        home={home}
        now={now}
        wide={shown.at(-1) === "automations" && lastWide}
        onAll={() => onList("automations")}
      />
    ),
    companyNumber: (
      <WeekTile home={home} onList={onList} wide={lastWide && shown.at(-1) === "companyNumber"} />
    ),
    computers: (
      <ComputerTile
        key={covered ? "covered" : "visible"}
        home={home}
        onAll={() => onList("computers")}
      />
    ),
    callBack: <CallTile home={home} now={now} />,
  };
  return (
    <>
      <HomeHead
        home={home}
        now={now}
        onList={onList}
        onFailed={cardPage ? null : () => onList("failed")}
      >
        {save && roster ? (
          <TileChooser
            settings={settings}
            totals={!!results}
            save={(next) => {
              // Save on the press. A page transition would cover the chooser until its last frame.
              save(next);
              if (next.show !== settings.show) setChanging(true);
            }}
            order={order}
            buttonRef={customize}
            filled={filled}
            omitted={omitted}
            requests={cardPage}
          />
        ) : null}
      </HomeHead>
      {restore ? (
        <div className="look-restore-tiles">
          <p>
            <Trans>All tiles are hidden.</Trans>
          </p>
          <button
            type="button"
            className="look-button"
            data-tone="page"
            onClick={() => {
              save(showAllTiles(settings));
              customize.current?.focus();
            }}
          >
            <Trans>Show tiles</Trans>
          </button>
        </div>
      ) : null}
      <div
        className="look-grid"
        aria-busy={waiting || undefined}
        data-changing={changing ? "" : undefined}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setChanging(false);
        }}
        data-tiles={tiles}
        data-day-hidden={filled.day && !waiting && !enabled("day") ? "" : undefined}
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
        {waiting && !cardPage ? <Bones rows={3} /> : null}
        {shown.map((id) => (
          <Fragment key={id}>{content[id]}</Fragment>
        ))}
        {!showDay ? null : !dayKnown ? (
          <DayBones lanes={Math.min(lanesIn(layout), bots.length || lanesIn(layout))} />
        ) : (
          <DayTile day={day} home={home} layout={layout} now={now} onAll={() => onList("day")} />
        )}
      </div>
    </>
  );
}
