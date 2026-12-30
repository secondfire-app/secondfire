import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@secondfire/chat-ui/hooks";
import type { Bot, DashboardCardItem, HomeSendReceipt } from "@secondfire/contracts";
import { deadlineSignal, withAbort } from "@secondfire/core";
import type { HomeDecision, SendCommand } from "@secondfire/core/secondfire-home";
import { canUndoSend, homeDecisions, unsettled } from "@secondfire/core/secondfire-home";
import type { CSSProperties, ReactNode } from "react";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { queryClient, spaceQueries, useQueryUserId } from "../../lib/query/query";
import { useEventListener } from "../../lib/use-event-listener";
import { chordKeys, chordLabel, isApplePlatform } from "../../pages/shell/shell-shortcuts";
import { useChatListState } from "../chats/chat-list-state";
import { BotFace } from "../home/parts";
import { Icon } from "../icons";
import { cardsQuery, useWindowSpaceId } from "../look-reads";
import "./decide.css";

type Book = ReturnType<typeof homeDecisions>;
const idle = homeDecisions(
  async () => null,
  () => 0,
);
const Receipts = createContext<Book>(idle);
type Spots = Record<string, HTMLElement | undefined>;
type ReminderNotice = { userId: string; spaceId: string; time: string; reopen: () => void };
export const Reminder = createContext<(notice: ReminderNotice | null) => void>(() => {});
const Click = createContext<{ current: { x: number; y: number; at: number } | null } | null>(null);
const Visible = createContext<React.Dispatch<React.SetStateAction<Spots>> | null>(null);

/** Keep undo in the card while it is visible. A scroll or navigation moves it to the strip. */
export function UndoSpot({ entry, bot }: { entry: HomeDecision; bot?: Bot }) {
  const show = use(Visible);
  const version = entry.command.version;
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = spot.current;
    if (!el || !show) return;
    const remove = () =>
      show((current) => {
        if (current[version] !== el) return current;
        const next = { ...current };
        delete next[version];
        return next;
      });
    const observer = new IntersectionObserver(
      ([position]) => {
        if (position && position.intersectionRatio >= 0.95)
          show((current) => ({ ...current, [version]: el }));
        else remove();
      },
      { threshold: 0.95 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      remove();
    };
  }, [show, version]);
  return (
    <article className="look-hold">
      {bot ? <BotFace bot={bot} activity="waiting" size={28} /> : null}
      <div ref={spot} className="look-actions look-undo-slot" />
    </article>
  );
}

export function refreshDecision(userId: string, spaceId: string) {
  const { dashboard } = spaceQueries(userId, spaceId);
  void queryClient.invalidateQueries({ queryKey: dashboard.homeMail.key() });
  void queryClient.invalidateQueries({
    queryKey: cardsQuery(spaceQueries(userId, spaceId)).queryKey,
  });
}

/** Survives a change of page or Space, never a change of signed-in person. */
export function Decisions({ children }: { children: ReactNode }) {
  const userId = useQueryUserId();
  const book = useMemo(
    () =>
      homeDecisions(
        async (spaceId, input) => {
          if (!userId) return null;
          const signal = deadlineSignal(12_000);
          const request = spaceQueries(userId, spaceId).dashboard.homeSend.call(input, { signal });
          return withAbort(request, signal);
        },
        () => performance.now(),
      ),
    [userId],
  );
  const [spots, show] = useState<Spots>({});
  const entries = useSyncExternalStore(book.subscribe, book.snapshot);
  const last = useRef<{ x: number; y: number; at: number } | null>(null);
  const [notice, remind] = useState<ReminderNotice | null>(null);
  const spaceId = useWindowSpaceId();
  useTimeout(() => remind(null), notice ? 5000 : null, notice);
  const deferred =
    notice &&
    notice.spaceId === spaceId &&
    notice.userId === userId &&
    !entries.some((entry) => unsettled(entry.state))
      ? notice
      : null;
  const target = entries.length || deferred ? window : null;
  // Never let a double tap land on the action that moved under the user's finger.
  const blockSecondTap = (event: MouseEvent) => {
    const point = last.current;
    if (
      !point ||
      !event.detail ||
      performance.now() - point.at >= 700 ||
      Math.hypot(event.clientX - point.x, event.clientY - point.y) >= 40 ||
      (event.target instanceof Element && event.target.closest("[data-look-undo]"))
    )
      return;
    event.stopPropagation();
    event.preventDefault();
  };
  useEventListener(target, "mousedown", blockSecondTap, true);
  useEventListener(target, "click", blockSecondTap, true);
  useEventListener(target, "keydown", (event) => {
    const latest = entries.findLast((entry) => canUndoSend(entry, performance.now()));
    if (
      (!latest && !deferred) ||
      event.defaultPrevented ||
      event.repeat ||
      !(event.metaKey || event.ctrlKey) ||
      event.shiftKey ||
      event.altKey ||
      event.key.toLowerCase() !== "z"
    )
      return;
    if (
      event.target instanceof Element &&
      event.target.closest("input,textarea,[contenteditable=true]")
    )
      return;
    event.preventDefault();
    if (latest) void book.send(latest, "cancel");
    else deferred?.reopen();
  });
  return (
    <Receipts value={book}>
      <Click value={last}>
        <Reminder value={remind}>
          <Visible value={show}>{children}</Visible>
        </Reminder>
      </Click>
      {deferred ? <Reopen {...deferred} /> : null}
      {userId && entries.length ? (
        <div className="look-receipts">
          {entries.map((entry) => (
            <Receipt
              key={entry.command.version}
              book={book}
              entry={entry}
              userId={userId}
              spot={spots[entry.command.version]}
            />
          ))}
        </div>
      ) : null}
    </Receipts>
  );
}

function Reopen({ time, reopen }: ReminderNotice) {
  const apple = isApplePlatform();
  const shortcut = chordLabel({ apple }, chordKeys({ apple }, "Z"));
  return (
    <div className="look-receipts">
      <div role="status">
        <button
          type="button"
          className="look-reopen"
          aria-keyshortcuts={apple ? "Meta+Z" : "Control+Z"}
          onClick={reopen}
        >
          <Trans>
            Back {time}. Undo with {shortcut}
          </Trans>
        </button>
      </div>
    </div>
  );
}

export function useActiveSend() {
  const book = use(Receipts);
  const spaceId = useWindowSpaceId();
  const entries = useSyncExternalStore(book.subscribe, book.snapshot);
  return (card: DashboardCardItem) =>
    entries.find(
      ({ state, command, spaceId: original }) =>
        unsettled(state) &&
        original === spaceId &&
        command.messageId === card.messageId &&
        command.blockIndex === card.blockIndex &&
        command.threadId === card.threadId,
    );
}

export function useDecision(
  command: SendCommand | null,
  recipient: string,
  held?: HomeSendReceipt & { readAt?: number },
) {
  const book = use(Receipts);
  const last = use(Click);
  const spaceId = useWindowSpaceId();
  const userId = useQueryUserId();
  const entry = useSyncExternalStore(book.subscribe, book.snapshot).find(
    (item) => item.command.version === command?.version,
  );
  useEffect(() => {
    if (spaceId && userId && command && held)
      book.observe({ command, spaceId, recipient }, held, held.readAt);
  }, [command, recipient, book, spaceId, userId, held]);
  const reserve =
    book !== idle && command && userId && spaceId && !held && !entry
      ? (event: React.MouseEvent) => {
          if (last && event.detail)
            last.current = { x: event.clientX, y: event.clientY, at: performance.now() };
          void book.send({ spaceId, recipient, command }, "reserve");
        }
      : null;
  return { entry, reserve };
}

/** The local clock only changes the label. It cannot grant an approval or confirm a cancellation. */
function Receipt({
  book,
  entry,
  userId,
  spot: inline,
}: {
  book: Book;
  entry: HomeDecision;
  userId: string;
  spot?: HTMLElement;
}) {
  const { t } = useLingui();
  const { state, until, recipient } = entry;
  const chats = useChatListState(userId);
  const spot = chats.open ? undefined : inline;
  const left = useMemo(
    () => ({ "--left": `${Math.max(0, until - performance.now())}ms` }) as CSSProperties,
    [until, spot],
  );
  const waiting = unsettled(state);
  const checked = useRef(false);
  const [, tick] = useState(0);
  const now = performance.now();
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!waiting) refreshDecision(userId, entry.spaceId);
  }, [userId, entry.spaceId, waiting]);
  useTimeout(() => book.forget(entry), waiting ? null : 4000, entry);
  const check = () => void book.send(entry, "status");
  useEventListener(waiting ? window : null, "online", check);
  useEventListener(waiting ? window : null, "focus", check);
  // One reconciliation after the promised release, including if the Space changed in the meantime.
  useTimeout(
    () => {
      checked.current = true;
      check();
    },
    !checked.current && (state === "held" || state === "unknown")
      ? Math.max(0, until + 1200 - performance.now())
      : null,
    until,
  );
  useTimeout(
    () => tick((value) => value + 1),
    waiting && remaining ? Math.max(1, until - now - (remaining - 1) * 1000) : null,
    remaining,
  );
  const undo = canUndoSend(entry, now);
  const control = useRef<HTMLButtonElement>(null);
  const fromHere = useRef(state === "asking");
  useLayoutEffect(() => {
    // Moving the receipt from the strip into its card replaces the focused control.
    // Never steal focus for a reservation rediscovered on another device.
    if (!undo || !fromHere.current || !control.current) return;
    if (document.activeElement === document.body || !spot)
      control.current.focus({ preventScroll: true });
  }, [spot, undo]);
  const strip = (
    <div className="look-receipt">
      {spot ? null : <Icon name="mail" size={19} />}
      <span>
        <b role="status">
          {state === "cancelled" ? (
            <Trans>Sending cancelled</Trans>
          ) : state === "elapsed" ? (
            <Trans>The email was not sent. Try again.</Trans>
          ) : state === "invalid" ? (
            <Trans>Request changed. Review it again.</Trans>
          ) : state === "authorized" ? (
            <Trans>Sending authorized</Trans>
          ) : state === "unknown" ? (
            <Trans>Could not confirm the result</Trans>
          ) : state === "stopping" ? (
            <Trans>Cancelling…</Trans>
          ) : state === "asking" ? (
            <Trans>Preparing to send…</Trans>
          ) : remaining && spot ? (
            remaining === 1 ? (
              <Trans>The email goes out in 1 second</Trans>
            ) : (
              t`The email goes out in ${ph({ remaining })} seconds`
            )
          ) : remaining ? (
            <Trans>The email will go out shortly</Trans>
          ) : (
            <Trans>Checking the result…</Trans>
          )}
        </b>
        <bdi>{recipient}</bdi>
      </span>
      {!spot && state === "held" && remaining ? (
        <span role="timer" aria-label={t`Seconds left: ${ph({ remaining })}`}>
          {remaining}
        </span>
      ) : null}
      {undo ? (
        <button
          className="look-button"
          type="button"
          data-look-undo
          ref={control}
          onBlur={(event) => {
            if (event.relatedTarget) fromHere.current = false;
          }}
          onKeyDown={(event) => {
            if (event.repeat) event.preventDefault();
          }}
          style={left}
          onClick={() => void book.send(entry, "cancel")}
          aria-label={t`Undo sending to ${ph({ recipient })}`}
        >
          <Trans>Undo</Trans>
        </button>
      ) : null}
      {state === "unknown" || (state === "held" && !remaining) ? (
        <button
          className="look-button"
          type="button"
          onClick={() => void book.send(entry, "status")}
        >
          <Trans>Check</Trans>
        </button>
      ) : null}
    </div>
  );
  return spot ? createPortal(strip, spot) : strip;
}
