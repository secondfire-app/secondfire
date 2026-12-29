import { Icon } from "../icons";
import "./bot-tile.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem } from "@secondfire/contracts";
import { chatThreadKey } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import { isOpening, waitsFor } from "@secondfire/core/secondfire-home";
import {
  cardTitle,
  endedText,
  jobResult,
  jobTitle,
  openingOffers,
} from "@secondfire/i18n/secondfire-home";
import { cn, FieldLabel } from "@secondfire/ui-web";
import { useId, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { stopPilotChat } from "../../components/computers/secondfire-pilot";
import { DraftReview } from "../../lib/composer/secondfire-draft-review";
import { useSave } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { isComposingKey } from "../../pages/shell/shell-shortcuts";
import { useWindowSpaceId } from "../look-reads";
import { useOnline } from "../online";
import { VoiceWave } from "../voice-wave";
import { useChatDraft } from "./chat-draft";
import { botColor } from "./day-tile";
import type { HomeParts } from "./home-page";
import { FailedLine, ScreenRow, spacesWaiting, WaitingSpaces } from "./needs-you-tile";
import { Bones, BotFace, chatPath, NotFresh, WorkingWords } from "./parts";
import { RequestCard, WholeRequest } from "./request";
import type { HomeModel } from "./use-home";

/** No one has given it a job yet: all it does or asks is its greeting. */
export const isFirstDay = (bot: Bot, { readings, needs, jobs, tried }: HomeModel) =>
  !readings.bot.missing &&
  !tried.has(bot.id) &&
  !needs?.screens.length &&
  jobs.working.every(({ run }) => run.trigger === "created") &&
  (needs?.cards.every(isOpening) ?? true);

/**
 * Whether Home can already tell. A real request, or a stop at a screen, says at once that the bot
 * is not new. Otherwise its jobs say it, so what differs on the first day waits for them.
 */
export const knowsFirstDay = ({ readings, needs }: HomeModel) =>
  readings.bot.missing !== "waiting" ||
  Boolean(needs?.screens.length) ||
  needs?.cards.every(isOpening) === false;

/** One bot: what it asks, does and has done, and where to write to it. */
export function BotTile({
  bot,
  home,
  now,
  layout,
  room,
  alone,
  placed,
  first,
  onFailed,
  onList,
}: Pick<HomeParts, "home" | "now" | "layout" | "room" | "onList"> & {
  bot: Bot;
  alone: boolean;
  /** Alone, where the bot stands depends on what there is to say about it. */
  placed: boolean;
  first: boolean;
  onFailed: () => void;
}) {
  const own = ({ run }: HomeJob) => run.botId === bot.id;
  const reading = home.readings.bot;
  const cards = home.needs?.cards.filter((card) => card.botId === bot.id) ?? [];
  const screens = home.needs?.screens.filter((screen) => screen.botId === bot.id) ?? [];
  const screen = screens[0];
  const job = home.jobs.working.find(own);
  const failed = home.jobs.failed.filter(own);
  const stopped = waitsFor(bot, home.space);
  // Without the card page nothing says what a bot asks, but in the person's own chat it asks them.
  const waits = cards.length > 0 || !!screen || (!home.cardPage && stopped === "you");
  const known = !reading.missing && !reading.old;
  // With nothing to read about it, the bot stands in the middle with the place to write below it.
  const centred = first || (alone && known && !waits && !job);
  const spaceName = home.spaces.length > 1 ? (home.roster?.current.name ?? null) : null;
  const threadKey = chatThreadKey(`bot:${bot.id}`, bot.threadId);
  const card = placed && !first ? cards[0] : undefined;
  const amount = cards.length + screens.length - 1;
  const Card = alone && layout !== "narrow" ? WholeRequest : RequestCard;
  const write = (
    <WriteTo
      key={threadKey}
      threadKey={threadKey}
      bot={bot}
      first={first}
      opening={first ? cards[0] : undefined}
    />
  );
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
      {placed ? (
        <header>
          <Link to={`/app/${bot.id}`} aria-hidden="true" tabIndex={-1}>
            <BotFace
              bot={bot}
              size={size}
              activity={waits ? "waiting" : job ? "working" : undefined}
            />
          </Link>
          <div>
            <h2>
              <Link to={`/app/${bot.id}`}>{bot.name}</Link>
            </h2>
            {bot.description ? <p>{bot.description}</p> : null}
            {known || waits ? (
              <Status waits={waits} works={job !== undefined} stopped={stopped !== null} />
            ) : null}
          </div>
        </header>
      ) : (
        <Bones rows={3} />
      )}
      <div className="look-bot-now">
        {card || screen ? (
          <>
            {card ? (
              <Card card={card} bot={bot} now={now} spaceName={spaceName} own />
            ) : screen ? (
              <ScreenRow screen={screen} home={home} />
            ) : null}
            {amount > 0 ? (
              <button type="button" className="look-more" onClick={() => onList("requests")}>
                {amount === 1 ? (
                  <Trans context="requests not shown">One more</Trans>
                ) : (
                  <Trans context="requests not shown">{amount} more</Trans>
                )}
              </button>
            ) : null}
          </>
        ) : job && placed && !first ? (
          <AtWork job={job} />
        ) : placed && reading.missing === "waiting" ? (
          <Bones rows={2} />
        ) : null}
        <NotFresh reading={reading} />
      </div>
      {centred ? write : null}
      <div className="look-bot-past">
        {centred ? <Elsewhere home={home} /> : null}
        <Finished jobs={home.jobs.finished.filter(own).slice(0, 3)} now={now} />
        {failed.length > 0 ? <FailedLine failed={failed} home={home} onOpen={onFailed} /> : null}
      </div>
      {centred ? null : write}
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

function Finished({ jobs, now }: { jobs: readonly HomeJob[]; now: Date }) {
  if (jobs.length === 0) return null;
  return (
    <div className="look-done">
      <h3>
        <Trans>Finished jobs</Trans>
      </h3>
      <ul>
        {jobs.map((job) => {
          const requested = jobTitle(job);
          const result = jobResult(job);
          return (
            <li key={job.run.runId}>
              <Link className="look-row" to={chatPath(job.run)}>
                <Icon name="check" />
                <span className="look-row-text">
                  <b>{requested}</b>
                  {requested !== result ? <span>{result}</span> : null}
                </span>
                <time dateTime={job.run.updatedAt}>{endedText(job.run.updatedAt, now)}</time>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Status({
  waits,
  works,
  stopped,
}: {
  waits: boolean;
  works: boolean;
  /** It waits, but the app does not know for whom. */
  stopped: boolean;
}) {
  return (
    <p className="look-status" data-status={waits ? "waiting" : works ? "working" : "free"}>
      <i aria-hidden="true" />
      {waits ? (
        <Trans context="a bot">Waits for you</Trans>
      ) : works ? (
        <Trans context="a bot">At work</Trans>
      ) : stopped ? (
        <Trans context="a bot">Waits for an answer</Trans>
      ) : (
        <Trans context="a bot with nothing to do">Free</Trans>
      )}
    </p>
  );
}

/** What it is doing, with a way to watch it and to stop it. */
function AtWork({ job }: { job: HomeJob }) {
  const { t } = useLingui();
  const { run } = job;
  const online = useOnline();
  const chat = run.groupId ? { groupId: run.groupId } : { botId: run.botId };
  const stop = useSave({
    spaceId: useWindowSpaceId(),
    save: (_, rpc) => stopPilotChat(rpc, chat, run.runId),
    failed: t`Could not stop the job`,
    onSaved: () => spaceChanged("runs"),
  });
  return (
    <div className="look-work">
      <b>
        <WorkingWords text={jobTitle(job)} /> <VoiceWave runId={run.runId} />
      </b>
      <div className="look-actions">
        <Link className="look-button" to={chatPath(run)}>
          <Trans>Watch</Trans>
        </Link>
        <button
          type="button"
          className="look-button"
          data-tone="quiet"
          disabled={!online || stop.pending}
          onClick={() => stop.run()}
        >
          <Trans context="stops the job of a bot">Stop</Trans>
        </button>
      </div>
    </div>
  );
}

/** The box of the bot's own chat: what is written here waits there too. Only the chat sends. */
function WriteTo({
  threadKey,
  bot,
  first,
  opening,
}: {
  threadKey: string;
  bot: Bot;
  first: boolean;
  /** What a new bot asks. The box answers it, and the jobs it proposes can fill the box. */
  opening: DashboardCardItem | undefined;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, write] = useChatDraft(threadKey);
  const { name } = bot;
  const offers = opening ? openingOffers(opening) : [];
  const openChat = () => navigate(`/app/${bot.id}`);
  const form = (
    <form
      className="look-write"
      onSubmit={(event) => {
        event.preventDefault();
        openChat();
      }}
    >
      {first ? (
        <FieldLabel htmlFor={id} className="look-write-title">
          {opening ? cardTitle(opening) : <Trans>The first job, in your own words</Trans>}
        </FieldLabel>
      ) : null}
      <DraftReview threadKey={threadKey} />
      <textarea
        ref={box}
        id={id}
        rows={first ? 2 : 1}
        value={text}
        aria-label={first ? undefined : t`Write to ${name}`}
        placeholder={t`Write to ${name}`}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || isComposingKey(event.nativeEvent)) return;
          event.preventDefault();
          openChat();
        }}
      />
      <button type="submit" className="look-button" data-tone={first ? "decide" : "open"}>
        <Trans>Continue in the chat</Trans>
      </button>
    </form>
  );
  if (offers.length === 0) return form;
  const take = (offer: string) => {
    // What the person has already written stays.
    write(text.trim() && !offers.includes(text) ? `${text}\n${offer}` : offer);
    box.current?.focus();
  };
  return (
    <>
      {form}
      <ul className="look-offers" aria-label={t`Ideas to start from`}>
        {offers.map((offer) => (
          <li key={offer}>
            <button type="button" onClick={() => take(offer)}>
              {offer}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
