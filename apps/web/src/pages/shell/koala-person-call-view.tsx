import { t } from "@lingui/core/macro";
import { LinkifiedText } from "@rakazo/chat-ui/web";
import type { PersonCall } from "@rakazo/contracts";
import type { ComponentProps } from "react";
import { useEffect, useRef } from "react";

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

/** Only lists containing people need a bounded scroll surface; upstream-only lists stay unchanged. */
export function PersonMentionList({
  hasPeople,
  activeIndex,
  children,
  ...props
}: ComponentProps<"div"> & { hasPeople: boolean; activeIndex: number }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hasPeople)
      list.current
        ?.querySelectorAll<HTMLElement>('[role="option"]')
        [activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, hasPeople]);
  return (
    <div {...props} ref={list}>
      {hasPeople ? (
        <div
          data-person-mention-list
          className="max-h-[min(60dvh,32rem)] overflow-y-auto overscroll-contain"
        >
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
