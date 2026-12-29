import type { AppMarkName } from "@secondfire/secondfire-brand/look-app-marks";
import { AppMark, Icon } from "../icons";
import "./requests.css";
import { Trans } from "@lingui/react/macro";
import type { Bot, DashboardCardItem } from "@secondfire/contracts";
import type { CardSubject } from "@secondfire/i18n/secondfire-home";
import { cardAction, cardSubject, cardTitle, waitText } from "@secondfire/i18n/secondfire-home";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { cn } from "@secondfire/ui-web";
import { Link } from "react-router-dom";
import { cardPath } from "../look-address";
import { useOnline } from "../online";
import { BotFace, Dot } from "./parts";

const marks: Record<CardSubject["kind"], AppMarkName | null> = {
  email: "mail",
  message: "message",
  post: "website",
  payment: "bank",
  note: null,
};

/** Only a structured action names its app. Free text is never used to guess a destination. */
function AskingFace({
  bot,
  card,
  subject,
}: {
  bot: Bot | undefined;
  card: DashboardCardItem;
  subject: CardSubject | null;
}) {
  const connecting = card.block.kind === "app_connect" || card.block.kind === "mcp_approval";
  const mark = connecting ? "key" : subject && marks[subject.kind];
  return (
    <span className="look-face">
      <BotFace bot={bot} size={28} activity="waiting" />
      {mark ? <AppMark name={mark} /> : null}
    </span>
  );
}

/** Who asks, then what tells this request from the others. */
function RequestLine({
  card,
  fact = "",
  named = true,
}: {
  card: DashboardCardItem;
  fact?: string;
  named?: boolean;
}) {
  const about = fact || card.groupName;
  if (!named && !about) return null;
  return (
    <span>
      {named ? card.botName : null}
      {named && about ? <Dot /> : null}
      {about}
    </span>
  );
}

const waitsSince = (card: DashboardCardItem, now: Date) => (
  <time dateTime={card.createdAt}>{waitText(card.createdAt, now)}</time>
);

export function RequestRow({
  card,
  bot,
  now,
}: {
  card: DashboardCardItem;
  bot: Bot | undefined;
  now: Date;
}) {
  const subject = cardSubject(card.block);
  return (
    <Link className="look-ask-row" to={cardPath(card.id)}>
      <AskingFace bot={bot} card={card} subject={subject} />
      <span className="look-row-text">
        <b>{subject?.kind === "email" ? subject.title || cardAction(card) : cardTitle(card)}</b>
        <RequestLine
          card={card}
          fact={subject?.kind === "email" ? subject.detail : subject?.title}
        />
      </span>
      {waitsSince(card, now)}
    </Link>
  );
}

/** What would leave or be paid, small, as it is on the card. */
function Subject({ subject }: { subject: CardSubject }) {
  const payment = subject.kind === "payment";
  return (
    <div className="look-subject">
      {subject.kind === "note" ? null : subject.kind === "message" ? (
        <span className="look-bubbles" aria-hidden="true">
          <i />
          <i />
        </span>
      ) : (
        <span className="look-paper" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="look-row-text">
        <b>{payment ? subject.detail || <Trans>Payment</Trans> : subject.title}</b>
        {payment || !subject.text || subject.text === subject.title ? null : (
          <span>{subject.text.replace(/\s+/g, " ")}</span>
        )}
      </span>
      {payment ? <strong>{subject.title}</strong> : null}
    </div>
  );
}

/** The way to the card. Without a network it can be read there, and nothing more. */
function OpenCard({ card }: { card: DashboardCardItem }) {
  const online = useOnline();
  return (
    <div className="look-actions">
      {online ? null : (
        <span className="look-off">
          <Icon name="offline" />
          <Trans>Without a network you can read, not decide</Trans>
        </span>
      )}
      <Link className="look-button" data-tone="decide" to={cardPath(card.id)}>
        {online ? <Trans>Read and decide</Trans> : <Trans>Open</Trans>}
      </Link>
    </div>
  );
}

/** The request to read first. It is decided on its card, never from here. */
export function RequestCard({
  card,
  bot,
  now,
  spaceName,
  own = false,
  alone = false,
}: {
  card: DashboardCardItem;
  bot: Bot | undefined;
  now: Date;
  /** Set when the person has more than one Space, so it is clear whose name this uses. */
  spaceName: string | null;
  /** Inside the bot's own tile, which already says who asks. */
  own?: boolean;
  /** Under the bot drawn large, with room for all it asks. */
  alone?: boolean;
}) {
  const subject = cardSubject(card.block);
  return (
    <article className={cn("look-ask", alone && "look-ask-alone")}>
      {alone ? null : <AskingFace bot={bot} card={card} subject={subject} />}
      <div className="look-row-text">
        <b>{subject?.kind === "email" ? cardAction(card) : cardTitle(card)}</b>
        <RequestLine card={card} named={!own} />
      </div>
      {waitsSince(card, now)}
      {subject?.kind === "email" && subject.detail ? (
        <p className="look-recipient">
          <span>
            <Trans context="who receives an email or a message">Recipient</Trans>
          </span>
          <bdi>{subject.detail}</bdi>
        </p>
      ) : null}
      {subject ? <Subject subject={subject} /> : null}
      {spaceName ? (
        <p className="look-from">
          <Icon name="layers" />
          <span>
            {subject && subject.kind !== "note" ? (
              <Trans>
                From the <b>{spaceName}</b> {spaceLabel}, in your name
              </Trans>
            ) : (
              <Trans>
                From the <b>{spaceName}</b> {spaceLabel}
              </Trans>
            )}
          </span>
        </p>
      ) : null}
      <OpenCard card={card} />
    </article>
  );
}

/** Keep a short letter compact. Only letters that scroll need a whole line at each break. */
function fitLetter(letter: HTMLDivElement | null) {
  if (!letter) return;
  const observer = new ResizeObserver(() => {
    letter.classList.remove("scroll-fade-y");
    if (letter.scrollHeight > letter.clientHeight) letter.classList.add("scroll-fade-y");
  });
  observer.observe(letter);
  return () => observer.disconnect();
}

/** The request read whole, for a page that has the room: it still opens its card to decide. */
export function WholeRequest({
  card,
  bot,
  now,
  spaceName,
}: {
  card: DashboardCardItem;
  bot: Bot | undefined;
  now: Date;
  spaceName: string | null;
}) {
  const subject = cardSubject(card.block);
  if (!subject?.text)
    return <RequestCard card={card} bot={bot} now={now} spaceName={spaceName} own alone />;
  return (
    <article className="look-ask look-ask-whole">
      <header>
        <b>{cardAction(card)}</b>
        {waitsSince(card, now)}
      </header>
      <dl>
        {subject.detail ? (
          <div>
            <dt>
              <Trans context="who receives an email or a message">Recipient</Trans>
            </dt>
            <dd>
              <b>{subject.detail}</b>
            </dd>
          </div>
        ) : null}
        {spaceName ? (
          <div>
            <dt>
              <Trans context="the Space an email or a message leaves from">From</Trans>
            </dt>
            <dd>
              <Trans>{spaceName}, in your name</Trans>
            </dd>
          </div>
        ) : null}
        {subject.kind === "email" ? (
          <div>
            <dt>
              <Trans>Subject</Trans>
            </dt>
            <dd>{subject.title}</dd>
          </div>
        ) : null}
      </dl>
      <div key={card.id} ref={fitLetter} className="look-letter">
        {subject.text.split(/\n{2,}/).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      <OpenCard card={card} />
    </article>
  );
}
