import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { AwaySummary, AwaySummaryRow } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { ArrowUp, ChevronDown, ChevronLeft, ChevronRight, History } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "./away-summary.css";

export function awaySummaryChatPath(row: AwaySummaryRow): string {
  const path = row.groupId
    ? `/app/g/${encodeURIComponent(row.groupId)}`
    : `/app/${encodeURIComponent(row.botId)}`;
  const params = new URLSearchParams();
  if (row.messageId) params.set("m", row.messageId);
  if (!row.groupId) params.set("chat", row.threadId);
  return params.size ? `${path}?${params}` : path;
}

export function AwaySummaryCard({
  summary,
  active,
  mini,
  onOpen,
}: {
  summary?: AwaySummary;
  active: boolean;
  mini: boolean;
  onOpen: () => void;
}) {
  const { t } = useLingui();
  if (!summary?.rows.length) return null;
  const waiting = summary.rows.filter((row) => row.group === "waiting").length;
  const failed = summary.rows.filter((row) => row.group === "failed").length;
  const done = summary.rows.filter((row) => row.group === "done").length;
  return (
    <button
      type="button"
      data-testid="sidebar-away-summary"
      data-koala-away={waiting ? "waiting" : "news"}
      data-koala-press
      className="away-card"
      data-mini={mini || undefined}
      aria-current={active ? "page" : undefined}
      aria-label={t`While you were away`}
      title={mini ? t`While you were away` : undefined}
      onClick={onOpen}
    >
      <span className="away-card-icon" data-koala-away-part="icon">
        <History size={18} strokeWidth={1.6} />
        {mini && waiting ? <span className="away-dot" /> : null}
      </span>
      {mini ? null : (
        <>
          <span className="away-card-copy">
            <span className="away-card-title" data-koala-away-part="title">
              <Trans>While you were away</Trans>
            </span>
            <span
              className={`away-card-detail ${waiting ? "away-waiting" : ""}`}
              data-koala-away-part="detail"
            >
              {waiting ? (
                <Plural value={waiting} one="# waiting for you" other="# waiting for you" />
              ) : failed ? (
                <Plural value={failed} one="# unsuccessful job" other="# unsuccessful jobs" />
              ) : (
                <Plural value={done} one="# completed job" other="# completed jobs" />
              )}
            </span>
          </span>
          {waiting ? <span className="away-dot" data-koala-away-part="dot" /> : null}
          <ArrowUp aria-hidden="true" data-koala-away-arrow />
        </>
      )}
    </button>
  );
}

function dayDistance(date: Date, now: Date): number {
  return Math.round(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
      Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) /
      86_400_000,
  );
}

export function AwaySummaryPage({
  summary,
  onAcknowledge,
  onOpen,
  onBack,
  now = new Date(),
}: {
  summary?: AwaySummary;
  onAcknowledge: () => Promise<void>;
  onOpen: (row: AwaySummaryRow) => void;
  onBack: () => void;
  now?: Date;
}) {
  const { t, i18n } = useLingui();
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    page.current?.focus();
  }, []);
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const rows = summary?.rows ?? [];
  const canAcknowledge = rows.some((row) => row.group !== "waiting");
  const locale = i18n.locale;
  const clock = (date: Date) =>
    date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", hour12: false });
  const since = new Date(summary?.since ?? now);
  const days = dayDistance(since, now);
  const time = clock(since);
  const weekday = since.toLocaleDateString(locale, { weekday: "long" });
  const date = since.toLocaleDateString(locale, { day: "numeric", month: "long" });
  const singularHour = since.getHours() === 1;
  const period =
    days === 0
      ? singularHour
        ? t({ message: `since today at ${time}`, context: "one o’clock" })
        : t`since today at ${time}`
      : days === 1
        ? singularHour
          ? t({ message: `since yesterday at ${time}`, context: "one o’clock" })
          : t`since yesterday at ${time}`
        : days <= 6
          ? singularHour
            ? t({ message: `since ${weekday} at ${time}`, context: "one o’clock" })
            : t`since ${weekday} at ${time}`
          : singularHour
            ? t({ message: `since ${date} at ${time}`, context: "one o’clock" })
            : t`since ${date} at ${time}`;
  const when = (value: string) => {
    const date = new Date(value);
    const days = dayDistance(date, now);
    const time = clock(date);
    if (days === 0) return time;
    if (days === 1) return t`yesterday ${time}`;
    if (days <= 6) return `${date.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
    return date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  };
  const taskText = (row: AwaySummaryRow) => {
    const task = row.task;
    const from =
      task.kind === "request" ? "" : task.from || (task.kind === "handoff" ? t`another agent` : "");
    const text =
      task.kind === "request"
        ? task.text
        : task.kind === "message"
          ? from
            ? t`Message from ${from}`
            : t`Incoming message`
          : task.text
            ? t`Passed from ${from}: ${task.text}`
            : t`Passed from ${from}`;
    const group = row.groupName;
    return group ? t`${text}, in group ${group}` : text;
  };
  async function acknowledge() {
    if (saving) return;
    setSaving(true);
    setError(false);
    try {
      await onAcknowledge();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  const groups = [
    { key: "waiting", title: t`Waiting for you` },
    { key: "failed", title: t`Failed` },
    { key: "done", title: t`Done` },
  ] as const;
  return (
    <section
      ref={page}
      tabIndex={-1}
      className="away-page"
      data-koala-away-page=""
      aria-label={t`While you were away`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onBack();
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-away-row]"),
        ];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) {
          if (document.activeElement !== page.current) return;
          event.preventDefault();
          (event.key === "ArrowDown" ? buttons[0] : buttons.at(-1))?.focus();
          return;
        }
        event.preventDefault();
        buttons[
          Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
        ]?.focus();
      }}
    >
      {/* Koala, comparison v3 point F: a round key back and the title in the middle, as the
          other pages; the period under it. */}
      <header className="away-header" data-koala-away-head="">
        <button
          type="button"
          className="away-back"
          data-koala-glass="round"
          aria-label={t`Back to the list`}
          onClick={onBack}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <h1>
          <Trans>While you were away</Trans>
        </h1>
        {summary ? (
          <span className="away-period-desktop" data-koala-away-period="desktop">
            {period}
          </span>
        ) : null}
      </header>
      <div className="away-scroll">
        <div className="away-content" data-koala-away-content="">
          {summary ? (
            <p className="away-period-mobile" data-koala-away-period="mobile">
              {period}
            </p>
          ) : (
            <p className="away-empty" role="status">
              <Trans>Loading…</Trans>
            </p>
          )}
          {summary && rows.length === 0 ? (
            <p className="away-empty" role="status">
              <Trans>No work to review.</Trans>
            </p>
          ) : null}
          {groups.map((group) => {
            const all = rows
              .filter((row) => row.group === group.key)
              .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
            if (!all.length) return null;
            const visible = group.key === "done" && !expanded ? all.slice(0, 5) : all;
            const remaining = all.length - 5;
            return (
              <section
                className="away-group"
                data-koala-away-group=""
                key={group.key}
                aria-label={group.title}
              >
                <h2>
                  {group.title}
                  <span>{all.length}</span>
                </h2>
                {/* Koala, point F: the group's rows in one white group; what waits for the person
                    is the agent's koala, its name, «Needs an answer» and an arrow. */}
                <div data-koala-away-rows="">
                  {visible.map((row) => (
                    <button
                      type="button"
                      className="away-row"
                      data-away-row={row.runId}
                      data-waiting={group.key === "waiting" || undefined}
                      key={row.runId}
                      onClick={() => onOpen(row)}
                    >
                      <span className="away-avatar" data-koala-away-avatar="">
                        <BotAvatar
                          identity={row.botId}
                          color={row.color}
                          koalaAppearance={row.koalaAppearance ?? undefined}
                          size={44}
                        />
                      </span>
                      {group.key === "waiting" ? (
                        <>
                          <span className="away-row-copy">
                            <span className="away-name">{row.botName}</span>
                            <span data-koala-away-need="">{t`Needs an answer`}</span>
                          </span>
                          <ChevronRight aria-hidden="true" data-koala-away-row-arrow="" />
                        </>
                      ) : (
                        <>
                          <span className="away-row-copy">
                            <span className="away-row-title">
                              <span className="away-name">{row.botName}</span>
                              <span className="away-task">{taskText(row)}</span>
                            </span>
                            <span className="away-preview">
                              {row.preview ||
                                (row.hasAttachment ? t`Replied with an attachment` : "")}
                            </span>
                          </span>
                          <time className="away-time" dateTime={row.occurredAt}>
                            {when(row.occurredAt)}
                          </time>
                        </>
                      )}
                    </button>
                  ))}
                </div>
                {group.key === "done" && remaining > 0 ? (
                  <button
                    type="button"
                    className="away-more"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? <Trans>Show fewer</Trans> : <Trans>Show {remaining} more</Trans>}
                    <ChevronDown size={14} className={expanded ? "away-arrow-up" : ""} />
                  </button>
                ) : null}
                {group.key === "done" && summary?.hasMore ? (
                  <p className="away-overflow">
                    <Trans>There are more: find them in Activity</Trans>
                  </p>
                ) : null}
              </section>
            );
          })}
          {summary?.hasMore && !rows.some((row) => row.group === "done") ? (
            <p className="away-overflow">
              <Trans>There are more: find them in Activity</Trans>
            </p>
          ) : null}
        </div>
      </div>
      {canAcknowledge ? (
        <footer className="away-footer">
          <button type="button" disabled={saving} onClick={() => void acknowledge()}>
            <Trans>Mark as seen</Trans>
          </button>
          <span>
            <Trans>The summary closes and returns when there is something new.</Trans>
          </span>
          {error ? (
            <p role="alert">
              <Trans>Could not save your confirmation. Try again.</Trans>
            </p>
          ) : null}
        </footer>
      ) : null}
    </section>
  );
}
