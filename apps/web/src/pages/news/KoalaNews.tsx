import { Trans, useLingui } from "@lingui/react/macro";
import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { KoalaNewsEntry } from "@rakazo/contracts";
import { toast } from "@rakazo/ui-web";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronLeft, Megaphone } from "lucide-react";
import { useEffect, useRef } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { KOALA_GUIDE_ROUTE } from "../guide/koala-guide-route";
import {
  KOALA_NEWS_PATH,
  koalaNewsDay,
  koalaNewsEntryPath,
  useKoalaNewsRefresh,
  useKoalaNewsRoute,
  useKoalaNewsUnread,
} from "./koala-news-data";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): the page every person reads. A list of cards, newest
 * first, with a dot on the ones not opened yet; one entry in full at /app/news/<id>, which marks
 * it as read.
 */
export function KoalaNews({
  navigate,
  setMobileSidebarOpen,
}: {
  navigate: NavigateFunction;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const { active, newsId } = useKoalaNewsRoute();
  if (!active) return null;
  return (
    <section data-testid="koala-news-page" className="min-h-0 flex-1 overflow-auto bg-background">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 pt-4 pb-10 md:py-8">
        {newsId ? (
          <KoalaNewsEntryView id={newsId} navigate={navigate} />
        ) : (
          <KoalaNewsList navigate={navigate} onOpenNavigation={() => setMobileSidebarOpen(true)} />
        )}
      </div>
    </section>
  );
}

function RoundBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-koala-touch
      data-koala-glass="round"
      aria-label={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-full"
    >
      <ChevronLeft size={20} aria-hidden="true" />
    </button>
  );
}

function UnreadDot({ label }: { label: string }) {
  return (
    <span
      data-koala-news-unread=""
      role="img"
      aria-label={label}
      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary"
    />
  );
}

function KoalaNewsList({
  navigate,
  onOpenNavigation,
}: {
  navigate: NavigateFunction;
  onOpenNavigation: () => void;
}) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const refresh = useKoalaNewsRefresh();
  const unread = useKoalaNewsUnread();
  const list = useQuery(queries.koalaNews.list.queryOptions({ input: {} }));
  const markAll = useMutation({
    mutationFn: () => rpc.koalaNews.markRead({}),
    onSuccess: () => refresh(),
    onError: () => toast.error(t`It did not go through. Try again.`),
  });
  return (
    <>
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="md:hidden">
            <RoundBack label={t`Open navigation`} onClick={onOpenNavigation} />
          </span>
          <h1 className="flex-1 font-medium text-foreground text-heading3">
            <Trans>News</Trans>
          </h1>
        </div>
        <p className="text-muted-foreground text-body-sm">
          <Trans>
            What changes in Koala, for people and for agents, and how to use it. The agents read the
            same entries.
          </Trans>
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate(KOALA_GUIDE_ROUTE)}
            className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent"
          >
            <BookOpen size={15} aria-hidden="true" />
            <Trans>Open the Guide</Trans>
          </button>
          {unread ? (
            <button
              type="button"
              data-testid="koala-news-mark-all"
              disabled={markAll.isPending}
              onClick={() => markAll.mutate()}
              className="rounded-full border px-3 py-1.5 text-body-sm hover:bg-accent disabled:opacity-60"
            >
              <Trans>Mark all as read</Trans>
            </button>
          ) : null}
        </div>
      </header>
      {list.isError ? (
        <p role="alert">{t`Could not load this list.`}</p>
      ) : !list.data ? (
        <p className="text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      ) : !list.data.entries.length ? (
        <p className="rounded-xl border border-dashed p-4 text-muted-foreground text-body-sm">
          <Trans>No news yet. Every update of Koala will be told here.</Trans>
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t`News`}>
          {list.data.entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                data-testid="koala-news-entry"
                data-read={entry.read ? "true" : "false"}
                onClick={() => navigate(koalaNewsEntryPath(entry.id))}
                className="flex w-full items-start gap-3 rounded-xl border bg-card p-4 text-start hover:bg-accent"
              >
                {entry.read ? (
                  <span aria-hidden="true" className="size-2.5 shrink-0" />
                ) : (
                  <UnreadDot label={t`Not read`} />
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-label text-muted-foreground">
                    {koalaNewsDay(entry.publishedAt, i18n.locale)}
                  </span>
                  <span
                    className={`[overflow-wrap:anywhere] ${entry.read ? "font-medium" : "font-semibold"}`}
                  >
                    {entry.title}
                  </span>
                  <span className="text-muted-foreground text-body-sm [overflow-wrap:anywhere]">
                    {entry.summary}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-label text-muted-foreground">
        <Trans>Only the operator of this installation writes the news.</Trans>
      </p>
    </>
  );
}

function KoalaNewsEntryView({ id, navigate }: { id: string; navigate: NavigateFunction }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const entry = useQuery(queries.koalaNews.get.queryOptions({ input: { id } }));
  const back = () => navigate(KOALA_NEWS_PATH);
  return (
    <>
      <div className="flex items-center gap-3">
        <RoundBack label={t`Back to the news`} onClick={back} />
        <span className="text-body-sm text-muted-foreground">
          <Trans>News</Trans>
        </span>
      </div>
      {entry.isError ? (
        <p role="alert" className="rounded-xl border border-dashed p-4 text-body-sm">
          <Trans>This entry is not on the board any more.</Trans>
        </p>
      ) : !entry.data ? (
        <p className="text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      ) : (
        <KoalaNewsArticle entry={entry.data} />
      )}
    </>
  );
}

/** One entry in full. Opening it marks it as read for this person, once. */
export function KoalaNewsArticle({ entry }: { entry: KoalaNewsEntry }) {
  const { i18n } = useLingui();
  const rpc = useSpaceRpc();
  const refresh = useKoalaNewsRefresh();
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (entry.read || marked.current === entry.id) return;
    marked.current = entry.id;
    // A mark that does not go through leaves the dot; the next opening tries again.
    void rpc.koalaNews
      .markRead({ ids: [entry.id] })
      .then(() => refresh())
      .catch(() => {
        marked.current = null;
      });
  }, [entry.id, entry.read, rpc, refresh]);
  return (
    <article data-testid="koala-news-article" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <span className="text-label text-muted-foreground">
          {koalaNewsDay(entry.publishedAt, i18n.locale)}
        </span>
        <h1 className="font-medium text-foreground text-heading3 [overflow-wrap:anywhere]">
          {entry.title}
        </h1>
        <p className="text-muted-foreground">{entry.summary}</p>
      </header>
      <div className="rounded-xl border bg-card p-4">
        <ChatMarkdown>{entry.text}</ChatMarkdown>
      </div>
      {entry.howTo ? (
        <section className="flex flex-col gap-2 rounded-xl bg-muted/60 p-4">
          <h2 className="flex items-center gap-2 font-medium">
            <Megaphone size={16} aria-hidden="true" />
            <Trans>How to use it</Trans>
          </h2>
          <ChatMarkdown>{entry.howTo}</ChatMarkdown>
        </section>
      ) : null}
      {entry.images.map((image) => (
        <figure key={image.src} className="flex flex-col gap-1.5">
          <img
            src={image.src}
            alt={image.alt}
            loading="lazy"
            className="w-full rounded-xl border object-contain"
          />
          <figcaption className="text-label text-muted-foreground">{image.alt}</figcaption>
        </figure>
      ))}
    </article>
  );
}
