import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@secondfire/chat-ui/hooks";
import type { DashboardCardItem } from "@secondfire/contracts";
import { returnTimes, sameDay } from "@secondfire/core/secondfire-home";
import { cardTitle, dueTime, startText } from "@secondfire/i18n/secondfire-home";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { use, useState } from "react";
import type { StoredPreference } from "../../lib/preferences/stored-preference";
import { createStoredPreference } from "../../lib/preferences/stored-preference";
import { useQueryUserId } from "../../lib/query/query";
import { chordKeys, chordLabel, isApplePlatform } from "../../pages/shell/shell-shortcuts";
import { requestPreview } from "../home/request-words";
import { Icon } from "../icons";
import { useWindowSpaceId } from "../look-reads";
import { Reminder, useActiveSend } from "./undo";

type Reminders = Record<string, number>;
const stores = new Map<string, StoredPreference<Reminders>>();

function parse(raw: string | null): Reminders {
  if (!raw) return {};
  try {
    const values: unknown = JSON.parse(raw);
    if (values && typeof values === "object" && !Array.isArray(values))
      return Object.fromEntries(
        Object.entries(values).filter(([, at]) => Number.isSafeInteger(at)),
      );
  } catch {
    // A damaged preference should never hide a request.
  }
  return {};
}

/** Only a local reminder. Never dismiss or answer the server's pending question. */
function useReminders() {
  const userId = useQueryUserId();
  const spaceId = useWindowSpaceId();
  const key = `secondfire.reminders.${userId}.${spaceId}`;
  let store = stores.get(key);
  if (!store) {
    store = createStoredPreference({ key, parse, serialize: JSON.stringify });
    stores.set(key, store);
  }
  return { store, saved: store.use(), userId, spaceId };
}
const reminderId = (card: DashboardCardItem) =>
  JSON.stringify([card.id, card.createdAt, card.messageId, card.blockIndex]);

function returnAt(
  card: DashboardCardItem,
  saved: Reminders,
  now: Date,
  deadline = card.approvalDeadline,
) {
  const at = saved[reminderId(card)];
  return at && at > now.getTime() && (!deadline || at < Date.parse(deadline)) ? at : undefined;
}

export function useLater(card: DashboardCardItem, now: Date, mailDeadline?: string) {
  const { t } = useLingui();
  const { store, saved, userId, spaceId } = useReminders();
  const remind = use(Reminder);
  const id = reminderId(card);
  const due = card.approvalDeadline;
  const deadline =
    due && (!mailDeadline || Date.parse(due) < Date.parse(mailDeadline)) ? due : mailDeadline;
  function change(time?: number) {
    if (!store || !userId || !spaceId) return;
    if (time && (time <= Date.now() || (deadline && time >= Date.parse(deadline)))) return;
    const next = Object.fromEntries(
      Object.entries(store.get()).filter(([k, v]) => k !== id && v > now.getTime()),
    );
    if (time) next[id] = time;
    store.set(next);
    if (!time) return remind(null);
    const date = new Date(time);
    const hour = dueTime(date);
    const apple = isApplePlatform();
    remind({
      userId,
      apple,
      shortcut: chordLabel({ apple }, chordKeys({ apple }, "Z")),
      spaceId,
      time:
        time - now.getTime() === 3600000
          ? t`in an hour`
          : sameDay(date, now)
            ? t`at ${ph({ hour })}`
            : startText(date, now),
      reopen: () => {
        if (store.get()[id] === time) change();
        else remind(null);
      },
    });
  }
  return { at: returnAt(card, saved, now, deadline), deadline, change };
}

/** The greeting, portrait and timeline reflect a pending hold or a local reminder together. */
export function useDecisionStage(now: Date) {
  const { saved } = useReminders();
  const sending = useActiveSend();
  return (card: DashboardCardItem | undefined) => {
    if (!card) return;
    if (sending(card)) return "sending";
    if (returnAt(card, saved, now)) return "later";
  };
}

/** The page clock ticks every minute. Wake once inside that minute to retire a sensitive action. */
export function usePastDue(now: Date, deadline?: string, lead = 0) {
  const cutoff = deadline ? Date.parse(deadline) - lead : Infinity;
  const [, wake] = useState(0);
  const left = cutoff - Date.now();
  useTimeout(
    () => wake((tick) => tick + 1),
    left > 0 && cutoff <= now.getTime() + 60_000 ? left : null,
    cutoff,
  );
  return left <= 0;
}

export function WhenDue({ now, deadline }: { now: Date; deadline: string }) {
  const { t } = useLingui();
  const expired = usePastDue(now, deadline);
  const due = new Date(deadline);
  const time = sameDay(due, now) ? dueTime(due) : startText(due, now);
  return (
    <time className="look-deadline" dateTime={deadline}>
      {expired ? (
        <Trans context="an approval request">Expired</Trans>
      ) : sameDay(due, now) ? (
        t`Due ${ph({ time })}`
      ) : (
        t`Due on ${ph({ when: time })}`
      )}
    </time>
  );
}

export function Later({
  now,
  deadline,
  change,
}: {
  now: Date;
  deadline?: string;
  change: (at: number) => void;
}) {
  const { t } = useLingui();
  const options = returnTimes(now, deadline);
  if (options.every((row) => row.tooLate)) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="look-button look-later" data-tone="quiet">
        <Trans context="defer a request on Home">Not now</Trans>
        <Icon name="downSmall" size={14} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="look-menu look-menu-later"
        aria-label={t`Ask again`}
        side="top"
        align="end"
        sideOffset={7}
      >
        {options.map(({ kind, at, tooLate }) => {
          const time = dueTime(new Date(at));
          const title =
            kind === "hour"
              ? t`In an hour`
              : kind === "five"
                ? t`Today at ${ph({ time })}`
                : kind === "before"
                  ? t`At ${ph({ time })}`
                  : t`Tomorrow at ${ph({ time })}`;
          return (
            <DropdownMenuItem
              key={kind}
              label={title}
              disabled={tooLate}
              onClick={() => change(at)}
            >
              <Icon name="clock" size={16} />
              <span className="look-menu-text">
                <b>{title}</b>
                {tooLate && deadline ? (
                  <WhenDue deadline={deadline} now={now} />
                ) : kind === "before" ? (
                  <Trans>Half an hour before the deadline</Trans>
                ) : null}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Postponed({
  marked,
  card,
  now,
  at,
  deadline,
  change,
}: {
  card: DashboardCardItem;
  marked: boolean;
  now: Date;
  at: number;
  deadline?: string;
  change: () => void;
}) {
  const { t } = useLingui();
  const time = startText(new Date(at), now);
  return (
    <article className="look-reminder">
      <Icon name="clock" size={17} />
      <div>
        <b>{requestPreview(card, cardTitle(card), marked)}</b>
        <p role="status">
          {sameDay(new Date(at), now)
            ? t`Asks again at ${ph({ time })}`
            : t`Asks again ${ph({ when: time })}`}
          {deadline ? <WhenDue now={now} deadline={deadline} /> : null}
        </p>
      </div>
      <button type="button" className="look-button" onClick={() => change()}>
        <Trans context="reopen a deferred request">Read</Trans>
      </button>
    </article>
  );
}
