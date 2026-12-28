import "./bot-tile.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, RunActivityRow } from "@secondfire/contracts";
import { chatThreadKey } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import { activityPreview } from "@secondfire/i18n/activity";
import { endedText } from "@secondfire/i18n/secondfire-home";
import { cn, FieldLabel } from "@secondfire/ui-web";
import { ArrowUp, Check } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { stopPilotChat } from "../../components/computers/secondfire-pilot";
import { appendComposerDraftText } from "../../lib/composer/composer-draft";
import { useSave } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { isComposingKey } from "../../pages/shell/shell-shortcuts";
import { useWindowSpaceId } from "../look-reads";
import { botColor } from "./day-tile";
import type { HomeParts } from "./home-page";
import { FailedLine, ScreenRow, spacesWaiting, WaitingSpaces } from "./needs-you-tile";
import { Bones, BotFace, chatPath, NotFresh } from "./parts";
import { RequestCard, WholeRequest } from "./request";
import type { HomeModel } from "./use-home";

const minutesSince = (start: number, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - start) / 60_000));

/** Nothing is asked and nothing has ever come of a job, so the page introduces the bot. */
export const isFirstDay = (bot: Bot, { readings, needs, tried }: HomeModel) =>
  !readings.bot.missing && !needs?.count && !tried.has(bot.id);

/** One bot: what it asks, does and has done, and where to write to it. */
export function BotTile({
  bot,
  home,
  now,
  layout,
  room,
  alone,
  first,
  onFailed,
}: Pick<HomeParts, "home" | "now" | "layout" | "room"> & {
  bot: Bot;
  alone: boolean;
  first: boolean;
  onFailed: () => void;
}) {
  const own = (run: RunActivityRow) => run.botId === bot.id;
  const reading = home.readings.bot;
  const cards = home.needs?.cards.filter((card) => card.botId === bot.id) ?? [];
  const atScreen = home.needs?.screens.some((screen) => screen.id === bot.id) ?? false;
  const job = home.jobs.working.find(({ run }) => own(run));
  const failed = home.jobs.failed.filter(own);
  const waits = cards.length > 0 || atScreen;
  const known = !reading.missing;
  // With nothing to read about it, the bot stands in the middle with the place to write below it.
  const centred = first || (alone && known && !waits && !job);
  const spaceName = home.spaces.length > 1 ? (home.roster?.current.name ?? null) : null;
  const card = cards[0];
  const amount = cards.length - 1;
  const Card = alone && layout !== "narrow" ? WholeRequest : RequestCard;
  const size = first ? 132 : !alone ? 68 : !centred && room && room.height < 760 ? 98 : 118;
  return (
    <section
      className={cn(
        "look-tile look-bot",
        alone && "look-bot-alone",
        centred && "look-bot-centred",
        first && "look-bot-first",
      )}
      style={botColor(bot)}
      aria-label={bot.name}
      data-testid="look-bot"
    >
      {reading.missing === "waiting" ? (
        <Bones rows={3} />
      ) : (
        <header>
          <Link to={`/app/${bot.id}`} aria-hidden="true" tabIndex={-1}>
            <BotFace
              bot={bot}
              size={size}
              activity={waits ? "waiting" : job ? "working" : undefined}
            />
          </Link>
          <div>
            <h2>{bot.name}</h2>
            {bot.description ? <p>{bot.description}</p> : null}
            {known ? <Status waits={waits} job={job} now={now} first={first} /> : null}
          </div>
        </header>
      )}
      <div className="look-bot-now">
        {card ? (
          <>
            <Card card={card} bot={bot} now={now} spaceName={spaceName} own />
            {amount > 0 ? (
              <Link className="look-more" to="/app/dashboard">
                {amount === 1 ? (
                  <Trans context="requests not shown">One more</Trans>
                ) : (
                  <Trans context="requests not shown">{amount} more</Trans>
                )}
              </Link>
            ) : null}
          </>
        ) : atScreen ? (
          <ScreenRow bot={bot} />
        ) : job && !first ? (
          <AtWork job={job} />
        ) : null}
        <NotFresh reading={reading} />
      </div>
      <WriteTo bot={bot} first={first} />
      <div className="look-bot-past">
        {centred ? <Elsewhere home={home} /> : null}
        <Finished runs={home.jobs.finished.filter(own).slice(0, 3)} now={now} />
        {failed.length > 0 ? <FailedLine failed={failed} home={home} onOpen={onFailed} /> : null}
      </div>
    </section>
  );
}

function Elsewhere({ home }: { home: HomeModel }) {
  const spaces = spacesWaiting(home.spaces, home.roster?.current.id);
  return spaces.length > 0 ? (
    <div className="look-nothing">
      <WaitingSpaces spaces={spaces} />
    </div>
  ) : null;
}

function Finished({ runs, now }: { runs: readonly RunActivityRow[]; now: Date }) {
  if (runs.length === 0) return null;
  return (
    <div className="look-done">
      <h3>
        <Trans>Finished jobs</Trans>
      </h3>
      <ul>
        {runs.map((run) => (
          <li key={run.runId}>
            <Link className="look-row" to={chatPath(run)}>
              <Check aria-hidden="true" />
              <span className="look-row-text">
                <b>{activityPreview(run)}</b>
              </span>
              <time dateTime={run.updatedAt}>{endedText(run.updatedAt, now)}</time>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Status({
  waits,
  job,
  now,
  first,
}: {
  waits: boolean;
  job: HomeJob | undefined;
  now: Date;
  first: boolean;
}) {
  const state = waits ? "waiting" : job ? "working" : "free";
  let text: ReactNode;
  if (waits) text = <Trans context="a bot">Waits for you</Trans>;
  else if (!job) text = <Trans context="a bot with nothing to do">Free</Trans>;
  else if (first)
    text = <Link to={chatPath(job.run)}>{job.routine?.name ?? activityPreview(job.run)}</Link>;
  else if (job.startedAt === null) text = <Trans context="a bot">At work</Trans>;
  else {
    const minutes = minutesSince(job.startedAt, now);
    text = <Trans context="a bot">At work for {minutes} min</Trans>;
  }
  return (
    <p className="look-status" data-status={state}>
      <i aria-hidden="true" />
      {text}
    </p>
  );
}

/** What it is doing, with a way to watch it and to stop it. */
function AtWork({ job: { run, routine } }: { job: HomeJob }) {
  const { t } = useLingui();
  const chat = run.groupId ? { groupId: run.groupId } : { botId: run.botId };
  const stop = useSave({
    spaceId: useWindowSpaceId(),
    save: (_, rpc) => stopPilotChat(rpc, chat),
    failed: t`Could not stop the job`,
    onSaved: () => spaceChanged("runs"),
  });
  return (
    <div className="look-work">
      <b>{routine?.name ?? activityPreview(run)}</b>
      <span className="look-shine">
        <Trans>The work goes on</Trans>
      </span>
      <div className="look-actions">
        <Link className="look-button" to={chatPath(run)}>
          <Trans>Watch</Trans>
        </Link>
        <button
          type="button"
          className="look-button"
          data-tone="quiet"
          disabled={stop.pending}
          onClick={() => stop.run()}
        >
          <Trans context="stops the job of a bot">Stop</Trans>
        </button>
      </div>
    </div>
  );
}

/** What is written here becomes the chat's draft and the chat opens. Only the chat sends. */
function WriteTo({ bot, first }: { bot: Bot; first: boolean }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const id = useId();
  const [text, setText] = useState("");
  const { name } = bot;
  const openChat = () => {
    if (text.trim())
      appendComposerDraftText(chatThreadKey(`bot:${bot.id}`, bot.threadId), text.trim());
    navigate(`/app/${bot.id}`);
  };
  return (
    <form
      className="look-write"
      onSubmit={(event) => {
        event.preventDefault();
        openChat();
      }}
    >
      {first ? (
        <FieldLabel htmlFor={id} className="look-write-title">
          <Trans>The first job, in your own words</Trans>
        </FieldLabel>
      ) : null}
      <textarea
        id={id}
        rows={first ? 2 : 1}
        value={text}
        aria-label={first ? undefined : t`Write to ${name}`}
        placeholder={t`Write to ${name}`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || isComposingKey(event.nativeEvent)) return;
          event.preventDefault();
          openChat();
        }}
      />
      {first ? (
        <button type="submit" className="look-button" data-tone="decide">
          <Trans>Continue in the chat</Trans>
        </button>
      ) : (
        <button type="submit" aria-label={t`Continue in the chat`} title={t`Continue in the chat`}>
          <ArrowUp aria-hidden="true" />
        </button>
      )}
    </form>
  );
}
