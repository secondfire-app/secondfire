import "./chat-list.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Space } from "@secondfire/contracts";
import { chatSnoozed, inboxView } from "@secondfire/core";
import { needsYou } from "@secondfire/core/secondfire-home";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@secondfire/ui-web";
import { useIsMobile } from "@secondfire/ui-web/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import type { KeyboardEvent } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PasskeyOffer } from "../../components/account/PasskeyOffer";
import { authClient } from "../../lib/auth/auth";
import { usePagesForChat } from "../../lib/pages/pages";
import { useQueryUserId } from "../../lib/query/query";
import { rpcForSpace } from "../../lib/query/rpc";
import { useEventListener } from "../../lib/use-event-listener";
import { useLab, useWorkspaceApps } from "../../lib/use-lab";
import { shouldIgnoreDismissEscape } from "../../pages/shell/shell-shortcuts";
import { ArchivedChats } from "../../pages/shell/sidebar/archived-chats";
import {
  useInboxScope,
  useWebInboxFilter,
} from "../../pages/shell/sidebar/inbox-organization-scope";
import { ShellSidebarFooter } from "../../pages/shell/sidebar/shell-sidebar";
import { SidebarPins } from "../../pages/shell/sidebar/sidebar-pins";
import type { SnoozedChat } from "../../pages/shell/sidebar/snoozed-chats";
import { SnoozedChats } from "../../pages/shell/sidebar/snoozed-chats";
import { useSnoozeClock } from "../../pages/shell/sidebar/use-snooze-clock";
import { useOpenPanel, useOpenSettings } from "../frame/open-settings";
import { Icon } from "../icons";
import { dialogsOnScreen, openNewBot, openNewSpace, openSearch } from "../look-dialogs";
import { cardsQuery, rosterQuery, useLookQueries, useWindowSpaceId } from "../look-reads";
import { ChatListRow } from "./chat-list-row";
import type { ChatFilter } from "./chat-list-state";
import {
  chatListFocus,
  chatListFocused,
  chatListScroll,
  closeChatList,
  filterChatList,
  keepChatListScroll,
  pinChatList,
  searchChatList,
  showChatSearch,
  useChatListState,
} from "./chat-list-state";
import { chatSections } from "./chat-rows";
import { useChatActions } from "./use-chat-actions";

/** A list beside a page needs this much window; narrower, it can only lie over it. */
const DOCKING_WIDTH = "(width >= 1180px)";

function useWideWindow() {
  const [media] = useState(() => window.matchMedia(DOCKING_WIDTH));
  const [wide, setWide] = useState(media.matches);
  useEventListener(media, "change", () => setWide(media.matches));
  return wide;
}

/**
 * The chats, over whatever page is on screen. The narrow web keeps the chats' own drawer, so
 * this one is for the window with the bar beside the page.
 */
export function ChatList() {
  const userId = useQueryUserId();
  const state = useChatListState(userId ?? undefined);
  const wide = useWideWindow();
  const narrow = useIsMobile();
  if (narrow || !state.open) return null;
  return <ChatListPanel docked={state.pinned && wide} wide={wide} />;
}

function ChatListPanel({ docked, wide }: { docked: boolean; wide: boolean }) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const state = useChatListState(userId ?? undefined);
  const queries = useLookQueries();
  const spaceId = useWindowSpaceId();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const me = useQuery(queries.me.queryOptions()).data;
  const rosterRead = useQuery(rosterQuery(queries));
  const roster = rosterRead.data;
  const cardPage = useLab("dashboard");
  const cards = useQuery({ ...cardsQuery(queries), enabled: cardPage });
  const archivedBots = useQuery(queries.bots.listArchived.queryOptions()).data;
  const archivedGroups = useQuery(queries.groups.listArchived.queryOptions()).data;
  const now = useSnoozeClock(
    (roster?.spaces ?? []).flatMap((space) => [...space.bots, ...space.groups]),
  );
  const scope = useInboxScope();
  const currentSpaceId = spaceId ?? me?.spaceId ?? null;
  const spaces: Space[] = (roster?.spaces ?? []).map((space) =>
    space.id === roster?.current.id
      ? {
          ...space,
          bots: roster.current.bots,
          groups: roster.current.groups,
          botSections: roster.current.botSections,
        }
      : space,
  );
  const { menu, snooze, refresh, newGroup, openSpace } = useChatActions({
    queries,
    me,
    roster,
    spaces,
  });
  const openSpaceRef = useRef(openSpace);
  openSpaceRef.current = openSpace;
  const { filter: organization } = useWebInboxFilter(
    spaces,
    currentSpaceId,
    scope,
    userId ?? undefined,
    openSpaceRef,
  );
  const inbox = inboxView(spaces, organization);
  const waiting = cards.data ? needsYou(cards.data) : null;
  const cardChats = new Set(
    [...(waiting?.cards ?? []), ...(waiting?.screens ?? [])].map((c) => c.groupId ?? c.botId),
  );
  const sections = chatSections({
    spaces: inbox.spaces as Space[],
    query: state.query,
    filter: state.filter,
    currentSpaceId,
    cardChats,
    now,
  });
  const snoozed: SnoozedChat[] = (inbox.spaces as Space[]).flatMap((space) => {
    const origin = inbox.labels.get(space.id);
    return [
      ...space.bots
        .filter((chat) => chatSnoozed(chat, now))
        .map((chat) => ({ kind: "bot" as const, chat, origin })),
      ...space.groups
        .filter((chat) => chatSnoozed(chat, now))
        .map((chat) => ({ kind: "group" as const, chat, origin })),
    ];
  });

  const panel = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const rows = () => [...(panel.current?.querySelectorAll<HTMLElement>("[data-chat-row]") ?? [])];
  const loaded = roster !== undefined;

  useLayoutEffect(() => {
    if (loaded && scroller.current) scroller.current.scrollTop = chatListScroll();
  }, [loaded]);

  // Every request to open moves the keyboard here, once there is something to take it.
  const request = chatListFocus();
  useEffect(() => {
    if (!request || !loaded) return;
    const target =
      (state.searching
        ? panel.current?.querySelector<HTMLElement>("input")
        : (panel.current?.querySelector<HTMLElement>('[data-chat-row][aria-current="page"]') ??
          rows()[0])) ?? panel.current;
    target?.focus();
    chatListFocused();
  }, [request, loaded, state.searching]);

  // Going to a chat puts away a list that lies over the page.
  const shownAt = useRef(pathname);
  useEffect(() => {
    if (shownAt.current === pathname) return;
    shownAt.current = pathname;
    if (!docked) closeChatList();
  }, [pathname, docked]);

  useEventListener(
    docked ? null : window,
    "keydown",
    (event) => {
      // A menu, a dialog or a box being typed in takes its own Escape.
      if (event.key !== "Escape" || shouldIgnoreDismissEscape(event)) return;
      event.preventDefault();
      event.stopPropagation();
      closeChatList();
    },
    true,
  );

  function move(event: KeyboardEvent<HTMLElement>) {
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const inSearch = event.target instanceof HTMLInputElement;
    const next =
      event.key === "ArrowDown"
        ? all[at + 1]
        : event.key === "ArrowUp"
          ? at > 0
            ? all[at - 1]
            : panel.current?.querySelector<HTMLElement>("input")
          : event.key === "Home" && !inSearch
            ? all[0]
            : event.key === "End" && !inSearch
              ? all.at(-1)
              : null;
    if (next) {
      event.preventDefault();
      next.focus();
    } else if (event.key === "Enter" && inSearch && !event.nativeEvent.isComposing) {
      // Enter in the search opens the first chat found. It never sends anything.
      event.preventDefault();
      all[0]?.click();
    }
  }

  const openSettings = useOpenSettings();
  const openPanel = useOpenPanel();
  const session = authClient.useSession();
  const workspaceApps = useWorkspaceApps();
  const pages = usePagesForChat();
  const restricted = me?.webAliasRestricted === true;
  const filters: [ChatFilter, string][] = [
    ["waiting", t({ message: "Needs you", context: "cards waiting for the person" })],
    ["unread", t({ message: "Unread", context: "chat list filter" })],
    ["groups", t`Groups`],
  ];
  const headings = {
    pinned: t({ message: "Pinned", context: "chat list" }),
    latest: t({ message: "Latest", context: "chat list" }),
  };
  // Two headings only earn their place when there is something to tell apart.
  const headed = sections.length > 1 || sections[0]?.kind === "pinned";
  const empty = {
    waiting: t`Nobody is waiting for you`,
    unread: t`You have read everything`,
    groups: t`No groups here`,
  };
  const dialogs = dialogsOnScreen();

  return (
    <>
      {docked ? null : (
        <button
          type="button"
          className="look-chats-veil"
          aria-label={t`Close`}
          tabIndex={-1}
          onClick={closeChatList}
        />
      )}
      <aside
        ref={panel}
        className="look-chats"
        data-docked={docked || undefined}
        data-testid="look-chats"
        aria-label={t`Chats`}
        tabIndex={-1}
        onKeyDown={move}
      >
        <header>
          <h2>
            <Trans>Chats</Trans>
          </h2>
          <button
            type="button"
            className="look-chats-tool"
            aria-label={t`Search chats`}
            title={t`Search chats`}
            aria-pressed={state.searching}
            onClick={() => showChatSearch(!state.searching)}
          >
            <Icon name="search" size={18} />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              className="look-chats-tool"
              aria-label={t({ message: "New chat", context: "chat list" })}
              title={t({ message: "New chat", context: "chat list" })}
            >
              <Icon name="plus" size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="look-menu">
              <DropdownMenuItem onClick={openNewBot}>
                <Icon name="star" size={17} />
                <Trans>New bot</Trans>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={newGroup}>
                <Icon name="people" size={17} />
                <Trans>New group</Trans>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => dialogs?.setNewSectionTarget({ kind: "empty" })}>
                <Icon name="list" size={17} />
                <Trans>New section</Trans>
              </DropdownMenuItem>
              {restricted ? null : (
                <DropdownMenuItem onClick={openNewSpace}>
                  <Icon name="layers" size={17} />
                  <Trans>New Space</Trans>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {wide ? (
            <button
              type="button"
              className="look-chats-tool"
              aria-label={state.pinned ? t`Stop keeping the list open` : t`Keep the list open`}
              title={state.pinned ? t`Stop keeping the list open` : t`Keep the list open`}
              aria-pressed={state.pinned}
              onClick={() => pinChatList(!state.pinned)}
            >
              <Icon name="pin" size={18} />
            </button>
          ) : null}
        </header>
        {state.searching ? (
          <input
            type="search"
            className="look-chats-search"
            aria-label={t`Search chats`}
            placeholder={t`Search chats`}
            autoComplete="off"
            value={state.query}
            onChange={(event) => searchChatList(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              showChatSearch(false);
              rows()[0]?.focus();
            }}
          />
        ) : null}
        {/* biome-ignore lint/a11y/useSemanticElements: a group of filter buttons, not form fields. */}
        <div className="look-chats-filters" role="group" aria-label={t`Filter chats`}>
          {filters.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={state.filter === id}
              onClick={() => filterChatList(state.filter === id ? null : id)}
            >
              {name}
            </button>
          ))}
        </div>
        <div
          ref={scroller}
          className="look-chats-list"
          onScroll={(event) => keepChatListScroll(event.currentTarget.scrollTop)}
        >
          {rosterRead.isError && !roster ? (
            <p className="look-chats-empty" role="alert">
              <Trans>The chats could not be read.</Trans>{" "}
              <button type="button" onClick={() => void rosterRead.refetch()}>
                <Trans>Retry</Trans>
              </button>
            </p>
          ) : null}
          {sections.map((section) => (
            <section key={section.key}>
              {section.title || (headed && section.kind !== "section") ? (
                <h3>{section.title ?? headings[section.kind as "pinned" | "latest"]}</h3>
              ) : null}
              {section.rows.map((row) => (
                <ChatListRow
                  key={row.key}
                  row={row}
                  menu={menu}
                  current={
                    pathname ===
                    (row.kind === "bot" ? `/app/${row.chat.id}` : `/app/g/${row.chat.id}`)
                  }
                  onOpen={() => {
                    const path =
                      row.kind === "bot" ? `/app/${row.chat.id}` : `/app/g/${row.chat.id}`;
                    void openSpace(row.chat.spaceId, path);
                    if (!docked) closeChatList();
                  }}
                />
              ))}
              {section.kind === "pinned" && !restricted && me?.spaceId ? (
                <SidebarPins
                  rpc={rpcForSpace(me.spaceId)}
                  queries={queries}
                  enabled
                  includeCollections
                  onNavigate={navigate}
                  onOpenPage={pages.open}
                  onCloseMobileSidebar={() => {}}
                />
              ) : null}
            </section>
          ))}
          {loaded && sections.length === 0 ? (
            <p className="look-chats-empty">
              {state.query.trim() ? (
                <>
                  <Trans>No chat matches</Trans>{" "}
                  <button type="button" onClick={openSearch}>
                    <Trans>Search messages</Trans>
                  </button>
                </>
              ) : state.filter ? (
                empty[state.filter]
              ) : null}
            </p>
          ) : null}
          {!state.filter ? (
            <div className="look-chats-shelves">
              <SnoozedChats
                snoozed={snoozed}
                showSpaceSearch={Boolean(state.query)}
                now={now}
                snooze={snooze}
                openSpaceChat={(id, path) => void openSpace(id, path)}
              />
              <ArchivedChats
                archivedBots={archivedBots ?? []}
                archivedGroups={archivedGroups ?? []}
                showSpaceSearch={Boolean(state.query)}
                rpc={rpcForSpace(me?.spaceId ?? "")}
                refreshBots={async () => {
                  await refresh();
                }}
                setDeleteTarget={(bot) => dialogs?.setDeleteTarget(bot)}
                setDeleteGroupTarget={(group) => dialogs?.setDeleteGroupTarget(group)}
              />
            </div>
          ) : null}
          {state.filter || state.query ? null : (
            <div className="look-chats-foot">
              <PasskeyOffer />
              <ShellSidebarFooter
                mini={false}
                logos={[]}
                user={session.data?.user}
                billingEnabled={me?.billingEnabled}
                workspaceApps={workspaceApps}
                navLinks={me?.navLinks ?? []}
                activeSpaceId={me?.spaceId}
                closeMobileSidebar={() => {}}
                navigate={navigate}
                openSettings={openSettings}
                openIntegrations={
                  restricted ? undefined : () => openPanel({ kind: "integrations" })
                }
                webAliasRestricted={restricted}
                openSkills={restricted ? undefined : () => openPanel({ kind: "skills" })}
                openTemplates={() => openPanel({ kind: "templates" })}
                openSpaceChat={(id, path) => void openSpace(id, path)}
              />
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
