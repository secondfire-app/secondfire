import { Trans } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { readablePreview, showReversingMarks, showReversingMarksIn } from "@secondfire/core";
import { mailboxLabel as recipient } from "@secondfire/core/secondfire-home";
import type { CardSubject } from "@secondfire/i18n/secondfire-home";
import { cardAction, cardSubject, cardTitle, waitText } from "@secondfire/i18n/secondfire-home";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { cn, Disclosure } from "@secondfire/ui-web";
import type { ComponentProps } from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ReversingMarksNotice } from "../../components/messages/secondfire-marks-notice";
import { useQueryUserId } from "../../lib/query/query";
import { useChatListState } from "../chats/chat-list-state";
import { Actions } from "../decisions/actions";
import { Postponed, useLater, WhenDue } from "../decisions/later";
import { UndoSpot, useActiveSend } from "../decisions/undo";
import { Icon } from "../icons";
import { cardPath } from "../look-address";
import { MailFiles, useReviewedMail } from "./mail-files";
import type { Layout } from "./parts";
import { BotFace, Dot, PaperIcon } from "./parts";
import { RequestFace } from "./request-face";
import { markedRequest } from "./request-words";
import "./requests.css";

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
  const about = fact || (card.groupName && showReversingMarks(card.groupName));
  if (!named && !about) return null;
  return (
    <span>
      {named ? showReversingMarks(card.botName) : null}
      {named && about ? <Dot /> : null}
      {about}
    </span>
  );
}

const waitsSince = (card: DashboardCardItem, now: Date) => (
  <time dateTime={card.createdAt}>{waitText(card.createdAt, now)}</time>
);

/** The complete list observes exactly the version already open on Home. */
export function requestView(alone: boolean, layout: Layout) {
  return alone && layout !== "narrow" ? "whole" : "summary";
}

type RowProps = Pick<RequestProps, "card" | "bot" | "now">;

export function RequestRow({ expanded, ...props }: RowProps & { expanded?: "whole" | "summary" }) {
  return expanded ? (
    <ReviewedRow {...props} preview={expanded === "whole" ? 0 : undefined} />
  ) : (
    <Brief {...props} mail={null} />
  );
}

/** Use the same verified recipient and app mark without opening any other proposal. */
function ReviewedRow({ preview, ...props }: RowProps & { preview?: number }) {
  const { mail } = useReviewedMail(props.card, preview, "observe");
  return <Brief {...props} mail={mail} />;
}

function Brief({ card, bot, now, mail }: RowProps & { mail: HomeMail | null }) {
  const subject = about(card, showReversingMarksIn(mail));
  const title = subject?.kind === "email" ? subject.title || cardAction(card) : cardTitle(card);
  const preview = readablePreview({ title, body: "" }, markedRequest(card, mail));
  return (
    <Link className="look-ask-row" to={cardPath(card.id)}>
      <RequestFace card={card} subject={subject}>
        <BotFace bot={bot} size={28} activity="waiting" />
      </RequestFace>
      <span className="look-row-text">
        <b>
          {preview.body ? (
            <span role="note" className="look-name-warning">
              {preview.body}
            </span>
          ) : null}
          {preview.title}
        </b>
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
        <PaperIcon />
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

type RequestProps = {
  card: DashboardCardItem;
  bot: Bot | undefined;
  now: Date;
  /** Set when the person has more than one Space, so it is clear whose name this uses. */
  spaceName: string | null;
  /** Inside the bot's own tile, which already says who asks. */
  own?: boolean;
  /** Under the bot drawn large, with room for all it asks. */
  alone?: boolean;
};

function about(card: DashboardCardItem, mail: HomeMail | null): CardSubject | null {
  return mail
    ? { kind: "email", title: mail.subject, detail: mail.to, text: mail.body }
    : cardSubject(card.block);
}

function Addressee({ text }: { text: string }) {
  const { name, address } = recipient(text);
  if (!name)
    return (
      <b>
        <bdi>{address}</bdi>
      </b>
    );
  return (
    <>
      <b>
        <bdi>{name}</bdi>
      </b>
      <small>
        <bdi>{address}</bdi>
      </small>
    </>
  );
}

function MailAction({ mail, card }: { mail: HomeMail; card: DashboardCardItem }) {
  return mail.reply ? <Trans>Reply to the email</Trans> : cardTitle(card);
}

/** A compact request shows the real document and opens its card to decide. */
export function RequestCard(props: RequestProps) {
  const { mail } = useReviewedMail(props.card);
  return <Summary {...props} mail={mail} />;
}

function Summary({
  card,
  bot,
  now,
  spaceName: source,
  own = false,
  alone = false,
  mail: stored, // SECONDFIRE: reversing-marks
}: RequestProps & { mail: HomeMail | null }) {
  const spaceName = source && showReversingMarks(source);
  const marked = markedRequest(card, stored, source);
  const mail = showReversingMarksIn(stored);
  const subject = about(card, mail);
  const reminder = useLater(card, now, mail?.deadline);
  const active = useActiveSend()(card);
  if (active) return <CardUndo entry={active} bot={bot} />;
  if (reminder.at && !mail?.review?.held)
    return (
      <Postponed
        marked={marked}
        card={card}
        at={reminder.at}
        now={now}
        deadline={reminder.deadline}
        change={reminder.change}
      />
    );
  return (
    // SECONDFIRE: reversing-marks
    <article className={cn("look-ask", alone && "look-ask-alone")} data-marks-scope="">
      <ReversingMarksNotice show={marked} />
      {alone ? null : (
        <RequestFace card={card} subject={subject}>
          <BotFace bot={bot} size={28} activity="waiting" />
        </RequestFace>
      )}
      <div className={cn("look-row-text", mail && "look-mail-to")}>
        <b>
          {mail ? (
            <MailAction mail={mail} card={card} />
          ) : subject?.kind === "email" ? (
            cardAction(card)
          ) : (
            cardTitle(card)
          )}
        </b>
        <RequestLine
          card={card}
          named={!own}
          fact={mail && !mail.cc && !mail.bcc ? recipient(mail.to).address : mail?.to}
        />
        {mail?.cc ? (
          <span>
            <Trans context="Gmail send confirmation">Cc</Trans>
            <Dot />
            <bdi>{mail.cc}</bdi>
          </span>
        ) : null}
        {mail?.bcc ? (
          <span>
            <Trans context="Gmail send confirmation">Bcc</Trans>
            <Dot />
            <bdi>{mail.bcc}</bdi>
          </span>
        ) : null}
      </div>
      {reminder.deadline ? (
        <WhenDue deadline={reminder.deadline} now={now} />
      ) : (
        waitsSince(card, now)
      )}
      {!mail && subject?.kind === "email" && subject.detail ? (
        <p className="look-recipient">
          <span>
            <Trans context="who receives an email or a message">Recipient</Trans>
          </span>
          <bdi>{subject.detail}</bdi>
        </p>
      ) : null}
      {mail ? (
        // SECONDFIRE: reversing-marks
        <MailFiles key={`files-${card.id}`} mail={stored!} card={card} />
      ) : subject ? (
        <Subject subject={subject} />
      ) : null}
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
      <Actions
        marked={marked}
        bot={bot}
        card={card}
        now={now}
        mail={stored}
        later={reminder.change}
        deadline={reminder.deadline}
      />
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

/** The full request. Only an offer from the server can expose the five-second shortcut. */
export function WholeRequest(props: RequestProps) {
  const { card } = props;
  const { mail } = useReviewedMail(card, 0);
  const subject = about(card, showReversingMarksIn(mail));
  if (!subject || (!subject.text && !mail)) return <Summary {...props} mail={mail} own alone />;
  return <Letter key={mail?.review?.version ?? card.id} {...props} mail={mail} subject={subject} />;
}

function Letter({
  card,
  bot,
  now,
  spaceName: source,
  mail: stored,
  subject,
}: RequestProps & { mail: HomeMail | null; subject: CardSubject }) {
  const spaceName = source && showReversingMarks(source);
  const marked = markedRequest(card, stored, source);
  const mail = showReversingMarksIn(stored);
  const [preview, ready] = useState(false);

  const reminder = useLater(card, now, mail?.deadline);
  const active = useActiveSend()(card);
  if (active) return <CardUndo entry={active} bot={bot} />;
  if (reminder.at && !mail?.review?.held)
    return (
      <Postponed
        marked={marked}
        card={card}
        at={reminder.at}
        now={now}
        deadline={reminder.deadline}
        change={reminder.change}
      />
    );
  return (
    <article
      className="look-ask look-ask-whole"
      data-marks-scope=""
      data-complete={mail?.review ? true : undefined}
    >
      <header>
        <ReversingMarksNotice show={marked} />
        <b>{mail ? <MailAction mail={mail} card={card} /> : cardAction(card)}</b>
        {reminder.deadline ? (
          <WhenDue deadline={reminder.deadline} now={now} />
        ) : (
          waitsSince(card, now)
        )}
      </header>
      <dl>
        {subject.detail ? (
          <div>
            <dt>
              {mail ? (
                <Trans context="Gmail send confirmation">To</Trans>
              ) : (
                <Trans context="who receives an email or a message">Recipient</Trans>
              )}
            </dt>
            <dd>
              {mail ? (
                <Addressee text={subject.detail} />
              ) : (
                <b>
                  <bdi>{subject.detail}</bdi>
                </b>
              )}
            </dd>
          </div>
        ) : null}
        {mail?.cc ? (
          <div>
            <dt>
              <Trans context="Gmail send confirmation">Cc</Trans>
            </dt>
            <dd>
              <bdi>{mail.cc}</bdi>
            </dd>
          </div>
        ) : null}
        {mail?.bcc ? (
          <div>
            <dt>
              <Trans context="Gmail send confirmation">Bcc</Trans>
            </dt>
            <dd>
              <bdi>{mail.bcc}</bdi>
            </dd>
          </div>
        ) : null}
        {spaceName || mail?.account ? (
          <div>
            <dt>
              {mail?.account ? (
                <Trans context="label chosen for the mail connection">Connection name</Trans>
              ) : (
                <Trans context="the Space an email or a message leaves from">From</Trans>
              )}
            </dt>
            <dd>
              {mail?.account ? (
                <>
                  <bdi>{mail.account}</bdi>
                  {spaceName && spaceName !== mail.account ? (
                    <>
                      , {spaceLabel} {spaceName}
                    </>
                  ) : null}
                </>
              ) : (
                <Trans>{spaceName}, in your name</Trans>
              )}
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
        {mail?.review?.original ? (
          <div>
            <dt>
              <Trans context="email draft">Changes</Trans>
            </dt>
            <dd>
              <Disclosure
                summary={<Trans>Compare with the first draft</Trans>}
                contentClassName="look-original"
              >
                <bdi>{mail.review.original.to}</bdi>
                <p>{mail.review.original.subject}</p>
                <p>{mail.review.original.body}</p>
              </Disclosure>
            </dd>
          </div>
        ) : null}
      </dl>
      <div key={card.id} ref={fitLetter} className="look-letter">
        {mail?.review ? (
          <p>
            {mail.body.split(/(\n\n)/).map((text, index) =>
              text === "\n\n" ? (
                <span key={index} className="look-break">
                  {text}
                </span>
              ) : (
                text
              ),
            )}
          </p>
        ) : (
          subject.text.split(/\n{2,}/).map((paragraph, index) => <p key={index}>{paragraph}</p>)
        )}
        {mail?.html ? (
          <p>
            <Trans>Read the formatted message on the request.</Trans>
          </p>
        ) : null}
      </div>
      {stored ? (
        <MailFiles key={`files-${card.id}`} mail={stored} card={card} onReady={() => ready(true)} />
      ) : null}
      <Actions
        marked={marked}
        bot={bot}
        card={card}
        mail={stored}
        now={now}
        detail
        preview={preview}
        later={reminder.change}
        deadline={reminder.deadline}
      />
    </article>
  );
}

function CardUndo(props: Omit<ComponentProps<typeof UndoSpot>, "covered">) {
  const { open } = useChatListState(useQueryUserId() ?? undefined);
  return <UndoSpot {...props} covered={open} />;
}
