import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, Group, MemoryReceipt } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import "./koala-memory-receipt-view.css";

export type MemoryReceiptContext = {
  bots: Pick<Bot, "id" | "name" | "threadId" | "color" | "koalaAppearance">[];
  groups: Pick<Group, "id" | "threadId">[];
  navigate: (path: string) => void;
  rpc?: RpcClient;
};
function useReceiptText() {
  const { t, i18n } = useLingui();
  function attribution(receipt: MemoryReceipt, short = false) {
    if (!receipt.botName) return t`by hand`;
    if (receipt.startedByPerson && receipt.userName) {
      const name = receipt.userName;
      return t`for ${name}`;
    }
    switch (receipt.originType) {
      case "routine": {
        if (short) return t`from a scheduled activity`;
        const name = receipt.routineName;
        return name ? t`scheduled activity «${name}»` : t`scheduled activity`;
      }
      case "external":
        return short ? t`from a message received from outside` : t`message received from outside`;
      case "agent":
        return t`passed from another agent`;
      default:
        return t`other origin`;
    }
  }
  function actor(receipt: MemoryReceipt) {
    return receipt.botName ?? receipt.userName ?? t`Unknown person`;
  }
  function formatTime(createdAt: string, now = new Date()) {
    const locale = i18n.locale;
    const date = new Date(createdAt);
    const day = (value: Date) => `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(
      date,
    );
    if (day(date) === day(now)) return t`today ${time}`;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (day(date) === day(yesterday)) return t`yesterday ${time}`;
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
    }).format(date);
  }
  return { actor, attribution, formatTime };
}
function messagePath(receipt: MemoryReceipt, context?: MemoryReceiptContext) {
  if (!receipt.sourceThreadId || !receipt.sourceMessageId) return null;
  const bot = context?.bots.find((bot) => bot.threadId === receipt.sourceThreadId);
  const group = context?.groups.find((group) => group.threadId === receipt.sourceThreadId);
  const chat = group
    ? `/app/g/${encodeURIComponent(group.id)}`
    : bot
      ? `/app/${encodeURIComponent(bot.id)}`
      : null;
  return chat ? `${chat}?m=${encodeURIComponent(receipt.sourceMessageId)}` : null;
}
function MessageLink({
  receipt,
  context,
}: {
  receipt: MemoryReceipt;
  context?: MemoryReceiptContext;
}) {
  const { t } = useLingui();
  const [error, setError] = useState(false);
  const [opening, setOpening] = useState(false);
  if (!receipt.sourceThreadId || !receipt.sourceMessageId) return null;
  const path = messagePath(receipt, context);
  async function open() {
    if (!context?.rpc || opening) return;
    setOpening(true);
    setError(false);
    try {
      // The source can outlive the shell's roster snapshot (including an archived chat).
      const [bots, groups, archivedBots, archivedGroups] = await Promise.all([
        context.rpc.bots.list(),
        context.rpc.groups.list(),
        context.rpc.bots.listArchived(),
        context.rpc.groups.listArchived(),
      ]);
      const resolved = messagePath(receipt, {
        ...context,
        bots: [...bots, ...archivedBots],
        groups: [...groups, ...archivedGroups],
      });
      if (!resolved) throw new Error("Receipt source chat is no longer available");
      context.navigate(resolved);
    } catch {
      setError(true);
    } finally {
      setOpening(false);
    }
  }
  return (
    <span className="koala-memory-receipt-message">
      {path ? (
        <a
          href={path}
          onClick={(event) => {
            if (!context || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
              return;
            event.preventDefault();
            context.navigate(path);
          }}
        >
          <Trans>Open message</Trans>
        </a>
      ) : (
        <button type="button" disabled={opening} onClick={() => void open()}>
          <Trans>Open message</Trans>
        </button>
      )}
      {error ? <span role="alert">{t`Could not open message. Try again.`}</span> : null}
    </span>
  );
}
export function MemoryReceiptLatest({ receipts }: { receipts: MemoryReceipt[] }) {
  const { actor, attribution, formatTime } = useReceiptText();
  const latest = receipts[0];
  if (!latest) return null;
  return (
    <button
      type="button"
      className="koala-memory-receipt-latest"
      onClick={(event) => {
        const history =
          event.currentTarget.closest("article")?.querySelector(".koala-memory-receipt-history") ??
          event.currentTarget.parentElement?.querySelector(".koala-memory-receipt-history");
        history?.scrollIntoView({ block: "start", behavior: "instant" });
        if (history instanceof HTMLElement) history.focus({ preventScroll: true });
      }}
    >
      <span className="koala-memory-receipt-label">
        <Trans>Last change</Trans>
      </span>
      <span>
        {actor(latest)} {attribution(latest, true)}
      </span>
      <time dateTime={latest.createdAt}>{formatTime(latest.createdAt)}</time>
    </button>
  );
}
export function MemoryReceiptHistory({
  receipts,
  context,
  error,
  retry,
}: {
  receipts: MemoryReceipt[];
  context?: MemoryReceiptContext;
  error?: boolean;
  retry?: () => void;
}) {
  const { t, i18n } = useLingui();
  const { actor, attribution, formatTime } = useReceiptText();
  const [expanded, setExpanded] = useState(false);
  const recent = receipts.slice(0, 20);
  return (
    <section className="koala-memory-receipt-history" tabIndex={-1} aria-label={t`History`}>
      <h3>
        <Trans>History</Trans>
        {recent.length ? <span>{recent.length}</span> : null}
      </h3>
      {error ? (
        <p role="alert">
          <Trans>Could not load history.</Trans>{" "}
          <button type="button" onClick={retry}>
            <Trans>Try again</Trans>
          </button>
        </p>
      ) : !recent.length ? (
        <p className="koala-memory-receipt-empty">
          <Trans>No history before November 16.</Trans>
        </p>
      ) : (
        <>
          <ol>
            {recent.slice(0, expanded ? 20 : 5).map((receipt) => {
              const name = actor(receipt);
              const bot = context?.bots.find((bot) => bot.id === receipt.botId);
              return (
                <li key={receipt.id} className="koala-memory-receipt-row">
                  <span className="koala-memory-receipt-avatar">
                    {receipt.botName ? (
                      <LogoAvatar
                        size={24}
                        motion={false}
                        identity={receipt.botId ?? undefined}
                        avatarValue={bot?.color}
                        koalaAppearance={bot?.koalaAppearance}
                      />
                    ) : (
                      <span className="koala-memory-receipt-person" aria-hidden="true">
                        {Array.from(name)[0]}
                      </span>
                    )}
                  </span>
                  <span className="koala-memory-receipt-name">{name}</span>
                  <span className="koala-memory-receipt-attribution" title={attribution(receipt)}>
                    {attribution(receipt)}
                  </span>
                  <MessageLink receipt={receipt} context={context} />
                  <time
                    dateTime={receipt.createdAt}
                    title={new Intl.DateTimeFormat(i18n.locale, {
                      dateStyle: "long",
                      timeStyle: "short",
                    }).format(new Date(receipt.createdAt))}
                  >
                    {formatTime(receipt.createdAt)}
                  </time>
                </li>
              );
            })}
          </ol>
          {recent.length > 5 ? (
            <button
              type="button"
              className="koala-memory-receipt-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? t`Show less` : t`Show all changes`}
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
