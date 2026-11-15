import { Trans, useLingui } from "@lingui/react/macro";
import type { ConsultantComments, ConsultantDocument } from "@rakazo/contracts";
import { BotAvatar, LogoAvatar } from "@rakazo/ui-web";
import { ArrowUp, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useState } from "react";
import "./consultant.css";

export function Initial({ name, small = false }: { name: string; small?: boolean }) {
  return (
    <span className={`consultant-initial ${small ? "small" : ""}`} aria-hidden="true">
      {name.slice(0, 1).toLocaleUpperCase("it")}
    </span>
  );
}
export function AuthorAvatar({
  author,
  size = 32,
}: {
  author: ConsultantDocument["author"];
  size?: number;
}) {
  return author.color ? (
    <BotAvatar
      identity={author.name}
      color={author.color}
      koalaAppearance={author.koalaAppearance ?? undefined}
      size={size}
    />
  ) : (
    <Initial name={author.name} />
  );
}
export function ConsultantTime({ value }: { value: string }) {
  const { t } = useLingui();
  const date = new Date(value);
  const now = new Date();
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const time = date.toLocaleTimeString("it", { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return (
    <time dateTime={value}>
      {sameDay(date, now)
        ? time
        : sameDay(date, yesterday)
          ? t`yesterday ${time}`
          : date.toLocaleDateString("it", { day: "numeric", month: "short" })}
    </time>
  );
}
export function DocumentList<T extends ConsultantDocument & { consultantName?: string }>({
  rows,
  onOpen,
  company = false,
}: {
  rows: T[];
  onOpen: (row: T) => void;
  company?: boolean;
}) {
  const { t } = useLingui();
  return (
    <div className="consultant-list">
      {rows.map((row, i) => {
        const count = row.newComments;
        const news = count
          ? company
            ? count === 1
              ? t`1 new question`
              : t`${count} new questions`
            : count === 1
              ? t`1 new comment`
              : t`${count} new comments`
          : row.changed
            ? t`Changed since your last visit`
            : "";
        return (
          <button
            type="button"
            className="consultant-document-row"
            key={`${row.pageId}:${i}`}
            onClick={() => onOpen(row)}
          >
            <AuthorAvatar author={row.author} />
            <span className="consultant-row-copy">
              <span className="consultant-row-title">{row.title}</span>
              <span className="consultant-row-meta">
                <span>{t`by ${row.author.name}`}</span>
                {news ? <strong>{news}</strong> : null}
              </span>
            </span>
            {row.consultantName ? (
              <span className="consultant-with">{t`with ${row.consultantName}`}</span>
            ) : null}
            <span className="consultant-row-time">
              <ConsultantTime value={row.occurredAt} />
            </span>
            <span className={`consultant-dot ${news ? "on" : ""}`} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
export function EmptyDocuments({ company }: { company?: string }) {
  const { t } = useLingui();
  return (
    <div className="consultant-empty">
      <LogoAvatar size={56} motion={false} />
      <h1>
        <Trans>No documents shared yet</Trans>
      </h1>
      <p>
        {company
          ? t`When ${company} shares a document with you, you will find it here.`
          : t`Documents shared with consultants will appear here.`}
      </p>
    </div>
  );
}
export function CommentsPanel({
  data,
  onSend,
  onRemove,
  company = false,
  error,
  choice,
  replyTo,
}: {
  data?: ConsultantComments;
  onSend: (text: string) => Promise<unknown>;
  onRemove: (id: string) => Promise<unknown>;
  company?: boolean;
  error?: string;
  choice?: ReactNode;
  replyTo?: string;
}) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const firstUnread = data?.comments.findIndex((comment) => !comment.mine && comment.unread);
  const prompt = company
    ? replyTo
      ? t`Reply to ${replyTo}`
      : t`Reply to the consultant`
    : t`Write a question or comment`;
  async function send() {
    if (!text.trim() || busy || error || !data) return;
    setBusy(true);
    setFailure("");
    try {
      await onSend(text.trim());
      setText("");
    } catch {
      setFailure(t`Your comment was not sent. Try again.`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="consultant-comments" aria-label={t`Questions and comments`}>
      <h2>
        <Trans>Questions and comments</Trans> <span>{data?.comments.length ?? ""}</span>
      </h2>
      {choice}
      <div className="consultant-comments-scroll">
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          data?.comments.map((comment, index) => (
            <Fragment key={comment.id}>
              {index === firstUnread ? (
                <div className="consultant-new-divider">
                  <Trans>new</Trans>
                </div>
              ) : null}
              <article className="consultant-comment">
                <Initial name={comment.name} small />
                <div className="consultant-comment-body">
                  <div className="consultant-comment-by">
                    <strong>{comment.name}</strong>
                    <ConsultantTime value={comment.createdAt} />
                    {comment.mine ? (
                      <details className="consultant-comment-menu">
                        <summary aria-label={t`Comment options`}>
                          <MoreHorizontal size={16} />
                        </summary>
                        <button
                          type="button"
                          onClick={() => {
                            void onRemove(comment.id).catch(() =>
                              setFailure(t`Could not delete the comment.`),
                            );
                          }}
                        >
                          <Trans>Delete comment</Trans>
                        </button>
                      </details>
                    ) : null}
                  </div>
                  <div className="consultant-affiliation">{comment.affiliation}</div>
                  <p>{comment.text}</p>
                </div>
              </article>
            </Fragment>
          ))
        )}
      </div>
      <form
        className="consultant-comment-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {failure ? <p role="alert">{failure}</p> : null}
        <div className="consultant-composer">
          <textarea
            aria-label={prompt}
            placeholder={prompt}
            rows={1}
            maxLength={4000}
            value={text}
            disabled={busy || Boolean(error) || !data}
            onChange={(event) => {
              setText(event.target.value);
              event.target.style.height = "auto";
              event.target.style.height = `${Math.min(event.target.scrollHeight, 144)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="submit"
            aria-label={t`Send comment`}
            disabled={!text.trim() || busy || Boolean(error) || !data}
          >
            <ArrowUp size={19} />
          </button>
        </div>
      </form>
    </aside>
  );
}
