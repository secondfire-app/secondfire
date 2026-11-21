import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import { ChevronLeft, MoreHorizontal } from "lucide-react";
import type { CSSProperties, ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Koala fork, progetti e chat nella barra (21/11/2026), bozze di Leonardo `grafica/progetti` 5, 6,
 * 7 e 10: the same actions for a project row and a chat row. On the phone a long press opens the
 * grouped menu under a copy of the row; swiping right runs or shows the leading action (Fissa),
 * swiping left shows the trailing ones side by side (Archivia, Elimina) and a long swipe runs the
 * first. On the computer a «…» button shows on hover and on keyboard focus; right click opens it.
 * Shared with the agent name and role work (koala-nome-ruolo): labels and icons come from callers.
 */
export type KoalaRowAction = {
  id: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** A second level, such as «Sposta in»: a title and its choices. */
  submenu?: { title: string; items: KoalaRowAction[] };
};

export const KOALA_LONG_PRESS_MS = 450;
/** A finger that moves farther than this is scrolling or swiping, not pressing. */
export const KOALA_MOVE_TOLERANCE_PX = 8;
export const KOALA_SWIPE_ACTION_PX = 80;
/** A swipe past this share of the row runs the action instead of showing it. */
export const KOALA_FULL_SWIPE_SHARE = 0.6;

export type KoalaSwipeSettle =
  | { kind: "close" }
  | { kind: "open"; offset: number }
  | { kind: "run"; side: "leading" | "trailing" };

/** Where a released swipe ends: back in place, open on its buttons, or running the action. */
export function settleKoalaSwipe(
  offset: number,
  width: number,
  hasLeading: boolean,
  trailingCount: number,
): KoalaSwipeSettle {
  const full = Math.max(width, KOALA_SWIPE_ACTION_PX * 2) * KOALA_FULL_SWIPE_SHARE;
  if (offset > 0 && hasLeading) {
    if (offset >= full) return { kind: "run", side: "leading" };
    if (offset >= KOALA_SWIPE_ACTION_PX / 2) return { kind: "open", offset: KOALA_SWIPE_ACTION_PX };
  }
  if (offset < 0 && trailingCount > 0) {
    if (-offset >= full) return { kind: "run", side: "trailing" };
    if (-offset >= KOALA_SWIPE_ACTION_PX / 2)
      return { kind: "open", offset: -KOALA_SWIPE_ACTION_PX * trailingCount };
  }
  return { kind: "close" };
}

/** A swipe only moves toward a side that has actions, never farther than the row. */
export function clampKoalaSwipe(
  offset: number,
  width: number,
  hasLeading: boolean,
  trailingCount: number,
) {
  const most = Math.max(width, KOALA_SWIPE_ACTION_PX * 2);
  return Math.min(hasLeading ? most : 0, Math.max(trailingCount ? -most : 0, offset));
}

type Gesture = {
  pointerId: number;
  x: number;
  y: number;
  base: number;
  swiping: boolean;
  moved: boolean;
};

export function KoalaRowActions({
  label,
  groups,
  leading,
  trailing = [],
  preview,
  moreButton = false,
  className,
  children,
}: {
  /** Names the «…» button and the menu, such as «Azioni per Sito web». */
  label: string;
  groups: KoalaRowAction[][];
  leading?: KoalaRowAction;
  trailing?: KoalaRowAction[];
  /** The copy of the row shown above the long-press menu. */
  preview?: ReactNode;
  moreButton?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swallowClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [sheetFrom, setSheetFrom] = useState<DOMRect | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const swipes = Boolean(leading) || trailing.length > 0;
  const width = () => rowRef.current?.getBoundingClientRect().width ?? 0;
  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);

  const run = (action: KoalaRowAction | undefined) => {
    setOffset(0);
    setSheetFrom(null);
    setMenuOpen(false);
    if (action && !action.disabled) action.onSelect?.();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A new touch is a new intent: the click a past gesture left behind no longer counts.
    swallowClick.current = false;
    if (event.pointerType === "mouse" || gesture.current) return;
    gesture.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      base: offset,
      swiping: false,
      moved: false,
    };
    stopTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!gesture.current || gesture.current.moved) return;
      swallowClick.current = true;
      gesture.current = null;
      setOffset(0);
      setSheetFrom(rowRef.current?.getBoundingClientRect() ?? null);
    }, KOALA_LONG_PRESS_MS);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) > KOALA_MOVE_TOLERANCE_PX) {
      current.moved = true;
      stopTimer();
      // Mostly sideways: a swipe. Otherwise the list scrolls and the row stays put.
      current.swiping = swipes && Math.abs(dx) > Math.abs(dy);
      if (current.swiping) setDragging(true);
    }
    if (current.swiping)
      setOffset(clampKoalaSwipe(current.base + dx, width(), Boolean(leading), trailing.length));
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    stopTimer();
    setDragging(false);
    if (!current.swiping) {
      // A tap on an open row closes it instead of opening the chat or project.
      if (offset !== 0 && !current.moved) {
        swallowClick.current = true;
        setOffset(0);
      }
      return;
    }
    swallowClick.current = true;
    const settle = settleKoalaSwipe(offset, width(), Boolean(leading), trailing.length);
    if (settle.kind === "run") run(settle.side === "leading" ? leading : trailing[0]);
    else setOffset(settle.kind === "open" ? settle.offset : 0);
  };

  const style: CSSProperties = { transform: offset ? `translateX(${offset}px)` : undefined };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: touch gestures on the row; the «…» button and the row's own control are the keyboard path.
    <div
      ref={rowRef}
      data-koala-row-actions=""
      className={cn(
        "group/row relative flex min-w-0 items-center overflow-hidden [-webkit-touch-callout:none] [touch-action:pan-y]",
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={(event) => {
        if (gesture.current?.pointerId !== event.pointerId) return;
        gesture.current = null;
        stopTimer();
        setDragging(false);
        setOffset(0);
      }}
      onClickCapture={(event) => {
        // Only the row itself: the swipe buttons and the menu (a portal) take their taps.
        if (!swallowClick.current || !contentRef.current?.contains(event.target as Node)) return;
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (moreButton) setMenuOpen(true);
        else setSheetFrom(rowRef.current?.getBoundingClientRect() ?? null);
      }}
    >
      {leading && offset > 0 ? (
        <SwipeButton action={leading} side="leading" width={offset} onRun={() => run(leading)} />
      ) : null}
      {trailing.length && offset < 0 ? (
        <div className="absolute inset-y-0 right-0 flex" style={{ width: -offset }}>
          {trailing.map((action) => (
            <SwipeButton
              key={action.id}
              action={action}
              side="trailing"
              tone={action.danger ? "danger" : "muted"}
              onRun={() => run(action)}
            />
          ))}
        </div>
      ) : null}
      <div
        ref={contentRef}
        className={cn(
          "flex min-w-0 flex-1 items-center bg-inherit select-none",
          dragging ? "" : "transition-transform duration-200 ease-out",
        )}
        style={style}
      >
        <div className="min-w-0 flex-1">{children}</div>
        {moreButton ? (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={label}
                  data-koala-row-more=""
                  className="hidden h-11 w-0 shrink-0 place-items-center overflow-hidden rounded-lg text-muted-foreground opacity-0 [@media(hover:hover)]:grid transition-[width,opacity] hover:bg-sidebar-accent focus-visible:w-8 focus-visible:opacity-100 group-focus-within/row:w-8 group-focus-within/row:opacity-100 group-hover/row:w-8 group-hover/row:opacity-100 data-popup-open:w-8 data-popup-open:opacity-100"
                />
              }
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 p-0" aria-label={label}>
              <DesktopGroups groups={groups} onRun={run} />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {sheetFrom
        ? createPortal(
            <KoalaRowSheet
              label={label}
              groups={groups}
              preview={preview}
              from={sheetFrom}
              onRun={run}
              onClose={() => setSheetFrom(null)}
            />,
            document.body,
          )
        : null}
    </div>
  );
}

function SwipeButton({
  action,
  side,
  width,
  tone = "dark",
  onRun,
}: {
  action: KoalaRowAction;
  side: "leading" | "trailing";
  width?: number;
  tone?: "dark" | "muted" | "danger";
  onRun: () => void;
}) {
  return (
    <button
      type="button"
      data-koala-swipe={side}
      disabled={action.disabled}
      onClick={onRun}
      className={cn(
        "flex h-full flex-col items-center justify-center gap-1 overflow-hidden px-2 font-semibold text-label text-white",
        side === "leading" ? "absolute inset-y-0 left-0" : "min-w-0 flex-1",
        tone === "dark" && "bg-foreground text-background",
        tone === "muted" && "bg-muted-foreground",
        (tone === "danger" || action.danger) && "bg-destructive",
      )}
      style={width ? { width } : undefined}
    >
      <span aria-hidden="true">{action.icon}</span>
      <span className="truncate">{action.label}</span>
    </button>
  );
}

/** A «…» key that is always shown, such as in a page's header (bozza 3), with the same menu. */
export function KoalaActionsButton({
  label,
  groups,
  className,
}: {
  label: string;
  groups: KoalaRowAction[][];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={label}
            data-koala-actions-button=""
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-full bg-background text-foreground shadow-sm",
              className,
            )}
          />
        }
      >
        <MoreHorizontal size={20} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 p-0" aria-label={label}>
        <DesktopGroups
          groups={groups}
          onRun={(action) => {
            setOpen(false);
            if (!action.disabled) action.onSelect?.();
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DesktopGroups({
  groups,
  onRun,
}: {
  groups: KoalaRowAction[][];
  onRun: (action: KoalaRowAction) => void;
}) {
  const item = (action: KoalaRowAction) =>
    action.submenu ? (
      <DropdownMenuSub key={action.id}>
        <DropdownMenuSubTrigger
          className="min-h-10 gap-3 rounded-none px-4"
          disabled={action.disabled}
        >
          <span className="flex-1">{action.label}</span>
          <span aria-hidden="true">{action.icon}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-64 p-0">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="px-4 pt-3 pb-1 text-muted-foreground">
              {action.submenu.title}
            </DropdownMenuLabel>
            {action.submenu.items.map(item)}
          </DropdownMenuGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ) : (
      <DropdownMenuItem
        key={action.id}
        variant={action.danger ? "destructive" : "default"}
        disabled={action.disabled}
        className="min-h-10 justify-between gap-3 rounded-none px-4"
        onClick={() => onRun(action)}
      >
        <span>{action.label}</span>
        <span aria-hidden="true">{action.icon}</span>
      </DropdownMenuItem>
    );
  return groups.map((group, index) => (
    <DropdownMenuGroup key={group.map((action) => action.id).join(" ")}>
      {index ? <DropdownMenuSeparator className="mx-0 my-0 h-2 bg-muted" /> : null}
      {group.map(item)}
    </DropdownMenuGroup>
  ));
}

/** The phone menu: the pressed row on a blurred page, the groups under it. */
function KoalaRowSheet({
  label,
  groups,
  preview,
  from,
  onRun,
  onClose,
}: {
  label: string;
  groups: KoalaRowAction[][];
  preview: ReactNode;
  from: DOMRect;
  onRun: (action: KoalaRowAction) => void;
  onClose: () => void;
}) {
  const [sub, setSub] = useState<KoalaRowAction | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(from.top);
  useLayoutEffect(() => {
    const height = stack.current?.getBoundingClientRect().height ?? 0;
    setTop(Math.max(16, Math.min(from.top, window.innerHeight - height - 16)));
  }, [from.top]);
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]:not([disabled])")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const item = (action: KoalaRowAction) => (
    <button
      key={action.id}
      type="button"
      role="menuitem"
      disabled={action.disabled}
      onClick={() => (action.submenu ? setSub(action) : onRun(action))}
      className={cn(
        "flex min-h-12 w-full items-center justify-between gap-4 border-border border-t px-5 text-left text-body first:border-t-0 disabled:opacity-50",
        action.danger && "text-destructive",
      )}
    >
      <span className="min-w-0 truncate">{action.label}</span>
      <span aria-hidden="true">{action.icon}</span>
    </button>
  );
  return (
    <div data-koala-row-sheet="" className="fixed inset-0 z-50 bg-black/25 backdrop-blur-md">
      <button
        type="button"
        tabIndex={-1}
        aria-label={label}
        data-koala-row-sheet-close=""
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={stack}
        className="absolute flex flex-col gap-3"
        style={{ top, left: Math.max(8, from.left), width: Math.max(0, from.width) }}
      >
        {preview ? (
          <div className="rounded-3xl bg-background px-4 py-3 shadow-lg">{preview}</div>
        ) : null}
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          className="w-64 max-w-full overflow-hidden rounded-3xl bg-popover text-popover-foreground shadow-lg"
        >
          {sub?.submenu ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => setSub(null)}
                className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-muted-foreground"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                {sub.submenu.title}
              </button>
              <div className="border-border border-t">{sub.submenu.items.map(item)}</div>
            </>
          ) : (
            groups.map((group, index) => (
              // biome-ignore lint/a11y/useSemanticElements: groups menu items, not form fields.
              <div
                key={group.map((action) => action.id).join(" ")}
                role="group"
                className={index ? "border-muted border-t-8" : undefined}
              >
                {group.map(item)}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
