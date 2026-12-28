import "./requests.css";
import { Trans } from "@lingui/react/macro";
import type { Bot, DashboardCardItem } from "@secondfire/contracts";
import type { CardSubject } from "@secondfire/core/secondfire-home";
import { cardSubject } from "@secondfire/core/secondfire-home";
import { waitText } from "@secondfire/i18n/secondfire-home";
import type { LucideIcon } from "lucide-react";
import { Layers, Mail, MessageCircle, Send, WalletCards, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import { cardPath } from "../look-address";
import { useOnline } from "../online";
import { BotFace, Dot } from "./parts";

const SUBJECT_ICONS: Record<CardSubject["kind"], LucideIcon | null> = {
  email: Mail,
  message: MessageCircle,
  post: Send,
  payment: WalletCards,
  note: null,
};

const isPaid = (subject: CardSubject) => subject.kind === "payment";

/** The one fact worth a row: what it costs, who receives it, or the note that comes with it. */
const factOf = (subject: CardSubject) =>
  isPaid(subject) ? subject.title : subject.detail || subject.title;

/** The bot that asks, with what it wants to use in the corner. */
function AskingFace({ bot, subject }: { bot: Bot | undefined; subject: CardSubject | null }) {
  const Icon = subject ? SUBJECT_ICONS[subject.kind] : null;
  return (
    <span className="look-face">
      <BotFace bot={bot} size={28} activity="waiting" />
      {Icon ? (
        <span className="look-app">
          <Icon aria-hidden="true" />
        </span>
      ) : null}
    </span>
  );
}

/** Who asks, then what tells this request from the others. */
function RequestLine({
  card,
  fact,
  named = true,
}: {
  card: DashboardCardItem;
  fact: string;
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
      <AskingFace bot={bot} subject={subject} />
      <span className="look-row-text">
        <b>{card.title}</b>
        <RequestLine card={card} fact={subject ? factOf(subject) : ""} />
      </span>
      {waitsSince(card, now)}
    </Link>
  );
}

/** What would leave or be paid, small, as it is on the card. */
function Subject({ subject }: { subject: CardSubject }) {
  const payment = isPaid(subject);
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

/** The request to read first. It is decided on its card, never from here. */
export function RequestCard({
  card,
  bot,
  now,
  spaceName,
  own = false,
}: {
  card: DashboardCardItem;
  bot: Bot | undefined;
  now: Date;
  /** Set when the person has more than one Space, so it is clear whose name this uses. */
  spaceName: string | null;
  /** Inside the bot's own tile, which already says who asks. */
  own?: boolean;
}) {
  const online = useOnline();
  const subject = cardSubject(card.block);
  return (
    <article className="look-ask">
      <AskingFace bot={bot} subject={subject} />
      <div className="look-row-text">
        <b>{card.title}</b>
        <RequestLine
          card={card}
          // The amount and the note are in the box below.
          fact={subject && !isPaid(subject) ? subject.detail : ""}
          named={!own}
        />
      </div>
      {waitsSince(card, now)}
      {subject ? <Subject subject={subject} /> : null}
      {spaceName ? (
        <p className="look-from">
          <Layers aria-hidden="true" />
          <span>
            {subject && subject.kind !== "note" ? (
              <Trans>
                From the <b>{spaceName}</b> Space, in your name
              </Trans>
            ) : (
              <Trans>
                From the <b>{spaceName}</b> Space
              </Trans>
            )}
          </span>
        </p>
      ) : null}
      <div className="look-actions">
        {online ? null : (
          <span className="look-off">
            <WifiOff aria-hidden="true" />
            <Trans>Without a network you can read, not decide</Trans>
          </span>
        )}
        <Link className="look-button" data-tone="open" to={cardPath(card.id)}>
          {online ? <Trans>Read and decide</Trans> : <Trans>Open</Trans>}
        </Link>
      </div>
    </article>
  );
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
    return <RequestCard card={card} bot={bot} now={now} spaceName={spaceName} own />;
  return (
    <article className="look-ask look-ask-whole">
      <header>
        <b>{card.title}</b>
        {waitsSince(card, now)}
      </header>
      <dl>
        {subject.detail ? (
          <div>
            <dt>
              <Trans context="who receives an email or a message">To</Trans>
            </dt>
            <dd>{subject.detail}</dd>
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
      <div className="look-letter">
        {subject.text.split(/\n{2,}/).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      <div className="look-actions">
        <Link className="look-button" data-tone="open" to={cardPath(card.id)}>
          <Trans>Read and decide</Trans>
        </Link>
      </div>
    </article>
  );
}
