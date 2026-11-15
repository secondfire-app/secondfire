import { t } from "@lingui/core/macro";
import { LinkifiedText } from "@rakazo/chat-ui/web";
import type { PersonCall } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import type { ComponentProps, ReactNode } from "react";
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
        className={`rounded-md px-0.5 py-0.5 ring-1 box-decoration-clone ${range.userId === meId ? "bg-primary/20 text-foreground ring-primary/50 font-semibold" : "bg-primary/10 ring-primary/35 text-foreground"}`}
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
      aria-label={t`Ti hanno chiamato`}
      title={t`Ti hanno chiamato`}
      className={`text-label font-semibold ${badge ? "grid size-3.5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-sidebar" : "text-primary"} ${className}`}
    >
      @
    </span>
  ) : null;
}

/** Add a section label without replacing the upstream picker's buttons or keyboard indices. */
export function personMentionRows(
  mention: ComposerMention,
  previous: ComposerMention | undefined,
  option: ReactNode,
): ReactNode[] {
  return mention.kind === "user" && previous?.kind !== "user"
    ? [
        <div
          key={`people:${mention.id}`}
          role="presentation"
          className="px-4 pt-2 text-label text-muted-foreground"
        >{t`Persone`}</div>,
        option,
      ]
    : [option];
}

/** Only the added people section needs a bounded scroll surface; upstream-only lists stay unchanged. */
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
