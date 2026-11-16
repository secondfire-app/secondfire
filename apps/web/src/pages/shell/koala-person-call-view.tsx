import { t } from "@lingui/core/macro";
import { LinkifiedText } from "@rakazo/chat-ui/web";
import type { PersonCall } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import type { Query } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { Children, Fragment, isValidElement, useEffect, useRef, useSyncExternalStore } from "react";
import { queryClient } from "../../lib/query";

export function PersonCallText({
  text,
  calls,
  meId,
  onOpenPage,
}: {
  text: string;
  calls: readonly Pick<PersonCall, "userId" | "ranges">[];
  meId?: string;
  onOpenPage?: ComponentProps<typeof LinkifiedText>["onOpenPage"];
}) {
  const ranges = calls
    .flatMap((call) => call.ranges.map((range) => ({ ...range, userId: call.userId })))
    .sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor || range.end > text.length || range.end <= range.start) continue;
    if (range.start > cursor)
      parts.push(
        <LinkifiedText key={`text-${cursor}`} onOpenPage={onOpenPage}>
          {text.slice(cursor, range.start)}
        </LinkifiedText>,
      );
    parts.push(
      <span
        key={`call-${range.start}`}
        data-person-call={range.userId}
        data-call-self={range.userId === meId ? "true" : undefined}
        // Koala: the highlight inherits the bubble's own text colour, so a called person stays legible on the coloured "you" bubble as well as on a muted one.
        className={`rounded-md px-0.5 py-0.5 ring-1 box-decoration-clone text-inherit ${range.userId === meId ? "bg-current/20 ring-current/50 font-semibold" : "bg-current/10 ring-current/35"}`}
      >
        {text.slice(range.start, range.end)}
      </span>,
    );
    cursor = range.end;
  }
  if (cursor < text.length)
    parts.push(
      <LinkifiedText key={`text-${cursor}`} onOpenPage={onOpenPage}>
        {text.slice(cursor)}
      </LinkifiedText>,
    );
  return <>{parts}</>;
}

export function PersonCallIndicator({
  unread,
  hasCall,
  badge = false,
  className = "",
}: {
  unread: boolean;
  hasCall: boolean;
  badge?: boolean;
  className?: string;
}) {
  return unread && hasCall ? (
    <span
      data-person-call-unread
      role="img"
      aria-label={t`You were mentioned`}
      title={t`You were mentioned`}
      // off-scale: the 16px unread replacement needs a 10px glyph, as specified for the compact sidebar.
      className={`font-semibold ${badge ? "grid size-4 place-items-center rounded-full bg-foreground text-background text-[10px] leading-none ring-2 ring-sidebar" : "text-label text-foreground"} ${className}`}
    >
      @
    </span>
  ) : null;
}

/** The people list of the `@` menu is loaded on demand; this is the first part of its cache key. */
export const COMPOSER_PEOPLE_KEY = "koala-composer-people";

function latestPeopleQuery() {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: [COMPOSER_PEOPLE_KEY] })
    .reduce<Query | undefined>(
      (latest, query) =>
        !latest ||
        Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >=
          Math.max(latest.state.dataUpdatedAt, latest.state.errorUpdatedAt)
          ? query
          : latest,
      undefined,
    );
}

/** True while the last attempt to load the people for the `@` menu has failed. */
export function useComposerPeopleFailed() {
  return useSyncExternalStore(
    (notify) => queryClient.getQueryCache().subscribe(notify),
    () => latestPeopleQuery()?.state.status === "error",
    () => false,
  );
}

function retryComposerPeople() {
  // The failure is already on screen; a second one keeps the same row.
  void latestPeopleQuery()
    ?.fetch()
    .catch(() => undefined);
}

const MENTION_HEADING =
  "px-4 pt-2.5 pb-1 text-label font-medium tracking-wide text-muted-foreground uppercase";

/**
 * The `@` list. With people in it, it scrolls inside a bounded surface and carries two small
 * headings, «People» and «Agents»; a list of the original kinds alone stays unchanged. When the
 * people could not be loaded it says so, instead of silently showing agents only.
 */
export function PersonMentionList({
  hasPeople,
  activeIndex,
  options = [],
  children,
  ...props
}: ComponentProps<"div"> & {
  hasPeople: boolean;
  activeIndex: number;
  options?: readonly Pick<ComposerMention, "kind">[];
}) {
  const list = useRef<HTMLDivElement>(null);
  const failed = useComposerPeopleFailed() && !hasPeople;
  const sectioned = hasPeople || failed;
  useEffect(() => {
    if (sectioned)
      list.current
        ?.querySelectorAll<HTMLElement>('[role="option"]')
        [activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, sectioned]);
  if (!sectioned)
    return (
      <div {...props} ref={list}>
        {children}
      </div>
    );
  const rows = Children.toArray(children).map((child, index) => {
    const people = options[index]?.kind === "user";
    const starts = index === 0 || (options[index - 1]?.kind === "user") !== people;
    return (
      <Fragment key={isValidElement(child) ? child.key : index}>
        {starts ? (
          <div role="presentation" data-mention-heading className={MENTION_HEADING}>
            {people ? t`People` : t`Agents`}
          </div>
        ) : null}
        {child}
      </Fragment>
    );
  });
  return (
    <div {...props} ref={list}>
      <div
        data-person-mention-list
        className="max-h-[min(60dvh,32rem)] overflow-y-auto overscroll-contain"
      >
        {rows}
        {failed ? (
          <>
            <div role="presentation" data-mention-heading className={MENTION_HEADING}>
              {t`People`}
            </div>
            <button
              type="button"
              data-testid="mention-people-failed"
              // The message field keeps the focus, as for the options above.
              onMouseDown={(event) => event.preventDefault()}
              onClick={retryComposerPeople}
              className="flex min-h-11 w-full items-center px-4 py-2.5 text-start text-body-sm text-muted-foreground hover:bg-accent"
            >
              {t`Could not load people. Try again.`}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
