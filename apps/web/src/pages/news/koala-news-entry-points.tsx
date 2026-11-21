import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronRight, Megaphone, X } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import {
  koalaNewsEntryPath,
  koalaNewsIsToday,
  useKoalaNewsRoute,
  useKoalaNewsUnread,
} from "./koala-news-data";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the ways into the board, outside the rows of the
 * bar (decision of the direction, 21/11): two entries of the account menu, a dot on the account
 * and on the bell, «Novità di Koala» at the top of the bell's list, and the «Novità di oggi»
 * card once after an update.
 */

/** A dot on a round key when entries wait unread. Drawn over the key's corner. */
export function KoalaNewsDot({ className = "" }: { className?: string }) {
  const unread = useKoalaNewsUnread();
  if (!unread) return null;
  return (
    <span
      data-koala-news-dot=""
      aria-hidden="true"
      className={`pointer-events-none absolute size-2.5 rounded-full bg-primary ring-2 ring-sidebar ${className}`}
    />
  );
}

const MENU_ROW = "w-full justify-start gap-2.5 font-normal";

/** «Novità» and «Guida» in the account menu, after Settings. */
export function KoalaNewsMenuItems({
  onOpenNews,
  onOpenGuide,
}: {
  onOpenNews: () => void;
  onOpenGuide: () => void;
}) {
  const { t } = useLingui();
  const unread = useKoalaNewsUnread();
  const news = t`News`;
  return (
    <>
      <Button
        variant="ghost"
        size="lg"
        data-testid="koala-news-menu-item"
        className={MENU_ROW}
        aria-label={unread ? t`${news}, ${unread} not read` : news}
        onClick={onOpenNews}
      >
        <Megaphone className="text-muted-foreground" strokeWidth={1.75} />
        {news}
        {unread ? (
          <span className="ms-auto rounded-full bg-primary px-2 text-label text-primary-foreground tabular-nums">
            {unread}
          </span>
        ) : null}
      </Button>
      <Button
        variant="ghost"
        size="lg"
        data-testid="koala-guide-menu-item"
        className={MENU_ROW}
        onClick={onOpenGuide}
      >
        <BookOpen className="text-muted-foreground" strokeWidth={1.75} />
        <Trans>Guide</Trans>
      </Button>
    </>
  );
}

/** At the top of the bell's list: the board, with its dot. */
export function KoalaNewsActivityRow({ onOpen }: { onOpen: () => void }) {
  const { t } = useLingui();
  const unread = useKoalaNewsUnread();
  const label = t`Koala news`;
  return (
    <button
      type="button"
      data-testid="koala-news-activity-row"
      aria-label={unread ? t`${label}, ${unread} not read` : label}
      onClick={onOpen}
      className="mb-1.5 flex min-h-11 w-full shrink-0 items-center gap-3 rounded-xl border bg-card px-3 py-2 text-start hover:bg-sidebar-accent"
    >
      <span className="relative grid size-8 shrink-0 place-items-center rounded-full bg-muted">
        <Megaphone size={16} aria-hidden="true" />
        {unread ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-primary ring-2 ring-card"
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{label}</span>
        <span className="truncate text-body-sm text-muted-foreground">
          {unread ? <Trans>{unread} not read</Trans> : <Trans>What changed in Koala</Trans>}
        </span>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
    </button>
  );
}

const SHOWN_IN_CARD = 3;

/**
 * «Novità di oggi»: once, at the first visit after an update. Asking the server for the card is
 * showing it, so it never comes back for the same entries, on this device or another. A tap on a
 * title opens the entry; the cross closes the card.
 */
export function KoalaNewsTodayCard({
  navigate,
  covered = false,
}: {
  navigate: (path: string) => void;
  /** The phone's bar covers the page: the card waits, so it is not spent unseen. */
  covered?: boolean;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const onBoard = useKoalaNewsRoute().active;
  const [closed, setClosed] = useState(false);
  const card = useQuery({
    ...queries.koalaNews.card.queryOptions(),
    enabled: !onBoard && !covered,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const entries = card.data?.entries ?? [];
  if (closed || onBoard || covered || !entries.length) return null;
  const today = entries.every((entry) => koalaNewsIsToday(entry.publishedAt));
  const more = entries.length - SHOWN_IN_CARD;
  const open = (path: string) => {
    setClosed(true);
    navigate(path);
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-30 flex justify-center px-4 md:top-16 md:justify-end md:px-6">
      <section
        data-testid="koala-news-today"
        aria-label={today ? t`Today's news` : t`News`}
        className="pointer-events-auto flex w-full max-w-sm flex-col gap-2 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg"
      >
        <header className="flex items-center gap-2">
          <Megaphone size={16} aria-hidden="true" className="text-primary" />
          <h2 className="flex-1 font-semibold">{today ? t`Today's news` : t`News`}</h2>
          <button
            type="button"
            aria-label={t`Close`}
            data-koala-touch
            onClick={() => setClosed(true)}
            className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-accent"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <ul className="flex flex-col">
          {entries.slice(0, SHOWN_IN_CARD).map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => open(koalaNewsEntryPath(entry.id))}
                className="flex min-h-11 w-full flex-col justify-center rounded-lg px-2 py-1.5 text-start hover:bg-accent"
              >
                <span className="font-medium [overflow-wrap:anywhere]">{entry.title}</span>
                <span className="line-clamp-1 text-body-sm text-muted-foreground">
                  {entry.summary}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => open("/app/news")}
          className="self-start rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
        >
          {more > 0 ? <Trans>And {more} more on the board</Trans> : <Trans>Open the board</Trans>}
        </button>
      </section>
    </div>
  );
}
