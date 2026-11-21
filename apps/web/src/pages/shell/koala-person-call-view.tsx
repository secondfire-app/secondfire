import { t } from "@lingui/core/macro";
import { LinkifiedText } from "@rakazo/chat-ui/web";
import type { PersonCall } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import type { Query } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import {
  Children,
  Fragment,
  isValidElement,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { queryClient } from "../../lib/query/query";
import { useKoalaChatsContext } from "./koala-chats-data";
import { revealMentionOption, useKoalaMentionSpace } from "./koala-mention-space";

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

type PeopleScope = { userId: string; spaceId: string } | null;
let peopleScope: PeopleScope = null;
const scopeListeners = new Set<() => void>();

/**
 * Says whose people the `@` menu is offering: the person signed in and the company on screen. The
 * menu then reports a failed load of that company only, never one left over from another company.
 */
export function setComposerPeopleScope(userId?: string | null, spaceId?: string | null) {
  const next = userId && spaceId ? { userId, spaceId } : null;
  if (next?.userId === peopleScope?.userId && next?.spaceId === peopleScope?.spaceId) return;
  peopleScope = next;
  for (const notify of scopeListeners) notify();
}

function scopedPeopleQuery(): Query | undefined {
  return peopleScope
    ? queryClient.getQueryCache().find({
        queryKey: [COMPOSER_PEOPLE_KEY, peopleScope.userId, peopleScope.spaceId],
        exact: true,
      })
    : undefined;
}

function subscribePeople(notify: () => void) {
  scopeListeners.add(notify);
  const unsubscribe = queryClient.getQueryCache().subscribe(notify);
  return () => {
    scopeListeners.delete(notify);
    unsubscribe();
  };
}

/** True while the last attempt to load the current company's people for the `@` menu has failed. */
export function useComposerPeopleFailed() {
  return useSyncExternalStore(
    subscribePeople,
    () => scopedPeopleQuery()?.state.status === "error",
    () => false,
  );
}

function retryComposerPeople() {
  // The failure is already on screen; a second one keeps the same row.
  void scopedPeopleQuery()
    ?.fetch()
    .catch(() => undefined);
}

const MENTION_HEADING =
  "px-4 pt-2.5 pb-1 text-label font-medium tracking-wide text-muted-foreground uppercase";

/** The row that replaces the people when they could not be loaded; a tap loads them again. */
function PeopleFailedRow() {
  return (
    <>
      <div role="presentation" data-mention-heading className={MENTION_HEADING}>
        {t`People`}
      </div>
      <button
        type="button"
        data-testid="mention-people-failed"
        // The message field keeps the focus, as for the options of the list.
        onMouseDown={(event) => event.preventDefault()}
        onClick={retryComposerPeople}
        className="flex min-h-11 w-full items-center px-4 py-2.5 text-start text-body-sm text-muted-foreground hover:bg-accent"
      >
        {t`Could not load people. Try again.`}
      </button>
    </>
  );
}

/**
 * A search with `@` that matches nothing while the people could not be loaded: the list has no
 * option to show, so this stands in its place and says why the person looked for is missing. It is
 * not a list: the keyboard has nothing to move through, and the field announces none.
 */
export function MentionPeopleFailed() {
  const failed = useComposerPeopleFailed();
  if (!failed) return null;
  return (
    <div
      data-testid="mention-people-failed-panel"
      className="mb-2 overflow-hidden rounded-[14px] border border-border bg-muted"
    >
      <PeopleFailedRow />
    </div>
  );
}

/**
 * The `@` list. With people in it, it scrolls inside a bounded surface and carries small headings:
 * «People», and over the rest «Agents» when they are all agents, «Agents and more» when groups,
 * routines or apps are among them. A list of the original kinds alone stays unchanged. When the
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
  // Koala fork, nome e ruolo (draft 3): in a team's chat the agents stand under «Nel team <nome>».
  const chats = useKoalaChatsContext();
  const team = chats?.removed ? undefined : chats?.chat?.team?.name;
  const sectioned = hasPeople || failed || Boolean(team);
  // Koala (20/11/2026): the menu keeps to the room the screen shows above the field, and the
  // chosen row stays in sight inside it, with or without people (koala-mention-space.ts).
  const space = useKoalaMentionSpace(list);
  const style = space.style ? { ...props.style, ...space.style } : props.style;
  const rowsKey = Children.toArray(children)
    .map((child) => (isValidElement(child) ? child.key : ""))
    .join("\n");
  useLayoutEffect(() => {
    if (list.current) revealMentionOption(list.current, activeIndex);
  }, [activeIndex, rowsKey, sectioned, space.space]);
  if (!sectioned)
    return (
      <div {...props} style={style} ref={list}>
        {children}
      </div>
    );
  const onlyAgents = options.every((option) => option.kind === "user" || option.kind === "bot");
  const rows = Children.toArray(children).map((child, index) => {
    const people = options[index]?.kind === "user";
    const starts = index === 0 || (options[index - 1]?.kind === "user") !== people;
    return (
      <Fragment key={isValidElement(child) ? child.key : index}>
        {starts ? (
          <div role="presentation" data-mention-heading className={MENTION_HEADING}>
            {people
              ? t`People`
              : team
                ? t`In the team ${team}`
                : onlyAgents
                  ? t`Agents`
                  : t`Agents and more`}
          </div>
        ) : null}
        {child}
      </Fragment>
    );
  });
  return (
    <div {...props} style={style} ref={list}>
      <div
        data-person-mention-list
        className="max-h-[min(60dvh,32rem)] overflow-y-auto overscroll-contain"
      >
        {rows}
        {failed ? <PeopleFailedRow /> : null}
      </div>
    </div>
  );
}
