import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, Group, NavLink } from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import { formatBillingDate } from "@rakazo/i18n/billing";
import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Sidebar,
} from "@rakazo/ui-web";
import { Library, Search, SlidersHorizontal } from "lucide-react";
import type { ReactNode, RefCallback, UIEvent } from "react";
import { useCallback, useRef, useState } from "react";
import { PasskeyOffer } from "../../../components/account/PasskeyOffer";
import { useUsageHint } from "../../../components/billing/PlanUsage";
import { useBilling } from "../../../components/billing/SubscriptionGate";
import { KoalaActivityTitle, KoalaCompanyMenuItem } from "../../../components/koala-access-create";
import { CreateOrganizationDialog } from "../../../components/spaces/CreateOrganizationDialog";
import { InviteDialog } from "../../../components/spaces/InviteDialog";
import { useSignOut } from "../../../lib/auth/sign-out";
import type { BotsSidebarDensity } from "../../../lib/preferences/bots-sidebar-density-pref";
import { useQueryUserId } from "../../../lib/query/query";
import { switchOrganization, useOrganizations } from "../../../lib/spaces/organizations";
import { KOALA_GUIDE_ROUTE } from "../../guide/koala-guide-route";
import { KOALA_NEWS_PATH } from "../../news/koala-news-data";
import {
  KoalaNewsActivityRow,
  KoalaNewsDot,
  KoalaNewsMenuItems,
} from "../../news/koala-news-entry-points";
import { ActivityList } from "../../space/ActivityList";
import { SpaceSearchResults } from "../../space/SpaceSearch";
import { useAppRail } from "../app-rail";
import type { ChatMenuState } from "../chat/chat-context-menu";
import { useKoalaCloseListOnOpenRow } from "../koala-menu";
import type { Panel } from "../right-panel-state";
import type { SettingsSection } from "../shell-overlay-url";
import { KoalaMoreBelow } from "./koala-more-below";
import { SidebarFooter } from "./sidebar-footer";
import { SidebarHeader } from "./sidebar-header";
import type { SidebarSearch } from "./use-sidebar-search";

/** Focuses the search box once it renders, its text selected so typing replaces it. */
export function focusSidebarSearch() {
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>('input[name="sidebar-search"]');
    input?.focus();
    input?.select();
  });
}

/**
 * Chromium keeps the top fade drawn when collapsing sections shrinks a scrolled list until it no
 * longer scrolls; replaying the fade's scroll-driven animations lets it settle at the top.
 */
function resetFadeWhenUnscrollable(event: UIEvent<HTMLDivElement>) {
  const list = event.currentTarget;
  if (list.scrollHeight > list.clientHeight) return;
  for (const animation of list.getAnimations()) {
    animation.cancel();
    animation.play();
  }
}

type User = { name?: string | null; email?: string; image?: string | null };

/** The bots sidebar: a drawer on phones, collapsible to icons elsewhere. */
export function ShellSidebar({
  scrollRef,
  isMobile,
  mobileOpen,
  setMobileOpen,
  density,
  collapsed,
  mini,
  setCollapsedPref,
  createMenuOpen,
  setCreateMenuOpen,
  search,
  bots,
  groups,
  collapsedSidebarSections,
  toggleSidebarSection,
  setPanel,
  navigate,
  setNewSpaceOpen,
  openAgentImport,
  setCreateBotOpen,
  chatMenu,
  roster,
  archived,
  user,
  boardEnabled,
  navLinks,
  openSettings,
  openIntegrations,
  openSkills,
  openSpaceChat,
  memoryEnabled = false,
  memoryActive = false,
  memoryBadge,
  awaySummaryCard,
  listLead,
}: {
  scrollRef: RefCallback<HTMLDivElement>;
  isMobile: boolean;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  density: BotsSidebarDensity;
  collapsed: boolean;
  mini: boolean;
  setCollapsedPref: (collapsed: boolean) => void;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  search: SidebarSearch;
  bots: Bot[];
  groups: Group[];
  collapsedSidebarSections: ReadonlySet<string>;
  toggleSidebarSection: (key: string) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  setCreateBotOpen: (open: boolean) => void;
  chatMenu: ChatMenuState;
  roster: ReactNode;
  archived: ReactNode;
  /** Koala: the foot of the menu no longer draws the apps' marks; the shell still passes them. */
  footerLogos?: Array<{ name: string; logo?: string | null }>;
  user: User | undefined;
  boardEnabled: boolean;
  navLinks: NavLink[];
  openSettings: (section: SettingsSection) => void;
  openIntegrations: () => void;
  openSkills: () => void;
  openSpaceChat: (spaceId: string, path: string) => void;
  memoryEnabled?: boolean;
  memoryActive?: boolean;
  /** Koala: what waits beside «Memoria», such as the memory keeper's questions. */
  memoryBadge?: ReactNode;
  awaySummaryCard?: ReactNode;
  /** Koala fork, Progetti: what leads the scrolling list (the projects), so a long list of
   *  projects scrolls with the agents and its last row never stays under the search bar. */
  listLead?: ReactNode;
}) {
  const { t } = useLingui();
  // Koala: on a phone, where the list is a page, a tap on the open agent's row closes it.
  useKoalaCloseListOnOpenRow(isMobile && mobileOpen, setMobileOpen);
  const rail = useAppRail();
  // Koala fork, barra dell'owner: the list, for the key that says it goes on under its edge.
  const koalaListRef = useRef<HTMLDivElement>(null);
  const listRef = useCallback(
    (list: HTMLDivElement | null) => {
      koalaListRef.current = list;
      const dispose = scrollRef(list);
      return () => {
        if (typeof dispose === "function") dispose();
        koalaListRef.current = null;
      };
    },
    [scrollRef],
  );
  const {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    searchHits,
    searchLoading,
    searchError,
    retrySearch,
    showSpaceSearch,
    jumpToSearchHit,
    activityMode,
    toggleActivityMode,
    activityFilters,
    setActivityFilters,
    activityFiltersExpanded,
    setActivityFiltersExpanded,
    activityFiltersId,
    activityFilterCount,
  } = search;
  return (
    <>
      <button
        type="button"
        aria-label={t`Close navigation`}
        data-koala-menu-veil=""
        aria-hidden={mobileOpen ? undefined : true}
        inert={mobileOpen ? undefined : true}
        tabIndex={mobileOpen ? undefined : -1}
        onClick={() => setMobileOpen(false)}
        className={`absolute inset-y-0 end-0 start-[min(calc(100%-48px),316px)] z-30 bg-overlay transition-opacity duration-150 ease-out motion-reduce:transition-none md:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <Sidebar
        collapsible={isMobile ? "none" : "icon"}
        side={document.documentElement.dir === "rtl" ? "right" : "left"}
        data-testid="bots-sidebar"
        data-koala-menu={isMobile ? "page" : "column"}
        data-space-switch="sidebar"
        inert={isMobile && !mobileOpen ? true : undefined}
        aria-hidden={isMobile && !mobileOpen ? true : undefined}
        data-bots-sidebar-density={density}
        data-collapsed={collapsed ? "true" : "false"}
        className={
          isMobile
            ? `absolute inset-y-0 start-0 z-40 flex w-[calc(100%-48px)] max-w-[316px] shrink-0 flex-col border-e border-sidebar-border bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none ${mobileOpen ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"}`
            : // The sidebar is fixed to the window edge, so it steps aside for the rail there.
              `h-full overflow-hidden border-sidebar-border ${rail ? "data-[side=left]:left-18 data-[side=right]:right-18" : ""}`
        }
      >
        <SidebarHeader
          mini={mini}
          createMenuOpen={createMenuOpen}
          setCreateMenuOpen={setCreateMenuOpen}
          activityMode={activityMode}
          toggleActivityMode={toggleActivityMode}
          searchOpen={searchOpen}
          onSearch={() => {
            if (searchOpen) {
              if (activityMode) setActivityFilters({ ...activityFilters, query: "" });
              else setQuery("");
              setSearchOpen(false);
              return;
            }
            setSearchOpen(true);
            focusSidebarSearch();
          }}
          setBotsSidebarCollapsedPref={setCollapsedPref}
          bots={bots}
          setMobileSidebarOpen={setMobileOpen}
          setPanel={setPanel}
          navigate={navigate}
          setNewSpaceOpen={setNewSpaceOpen}
          openAgentImport={openAgentImport}
          setCreateBotOpen={setCreateBotOpen}
        />
        {memoryEnabled ? (
          <button
            type="button"
            data-testid="sidebar-memory"
            data-koala-menu-key="memory"
            aria-label={t`Memory`}
            aria-current={memoryActive ? "page" : undefined}
            onClick={() => {
              setMobileOpen(false);
              navigate("/app/memory");
            }}
            // off-scale: the approved Memoria menu row uses 13.5px text.
            className={`koala-memory-nav mx-2.5 mb-1.5 flex h-11 shrink-0 items-center gap-3.5 rounded-xl px-3.5 text-[13.5px] font-medium ${memoryActive ? "" : "text-sidebar-foreground hover:bg-sidebar-accent"} ${mini ? "justify-center px-0" : ""}`}
          >
            <span className="grid size-8 shrink-0 place-items-center">
              <Library size={18} strokeWidth={1.6} />
            </span>
            {mini ? null : <Trans>Memory</Trans>}
            {memoryBadge}
          </button>
        ) : null}
        {awaySummaryCard}
        {mini ||
        !(
          searchOpen ||
          query ||
          (activityMode && (activityFilterCount > 0 || activityFiltersExpanded))
        ) ? null : (
          <InputGroup
            data-testid="sidebar-search"
            data-koala-menu-search
            className="mx-2.5 mb-3 w-auto rounded-xl bg-card dark:bg-input border border-border text-muted-foreground focus-within:border-ring"
          >
            <InputGroupAddon>
              <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              value={activityMode ? activityFilters.query : query}
              onChange={(e) => {
                if (activityMode) setActivityFilters({ ...activityFilters, query: e.target.value });
                else setQuery(e.target.value);
              }}
              onKeyDown={(event) => {
                if (
                  event.key !== "Escape" ||
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229
                )
                  return;
                // Handled here, so an open phone drawer stays open for this keypress.
                event.preventDefault();
                if (activityMode) setActivityFilters({ ...activityFilters, query: "" });
                else setQuery("");
                setSearchOpen(false);
              }}
              placeholder={activityMode ? t`Search runs` : t`Search`}
              aria-label={activityMode ? t`Search runs` : t`Search`}
              autoComplete="off"
              name="sidebar-search"
            />
            {activityMode ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-sm"
                  aria-label={t`Filters`}
                  aria-expanded={activityFiltersExpanded}
                  aria-controls={activityFiltersId}
                  onClick={() => setActivityFiltersExpanded((expanded) => !expanded)}
                  className="relative rounded-lg"
                >
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  {activityFilterCount > 0 ? (
                    <span
                      data-testid="activity-filter-indicator"
                      aria-hidden="true"
                      className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
                    />
                  ) : null}
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        )}
        <div
          ref={listRef}
          onScroll={resetFadeWhenUnscrollable}
          data-koala-menu-list
          className="rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2.5"
        >
          {activityMode && !mini && !showSpaceSearch ? <KoalaActivityTitle /> : null}
          {/* Koala fork, bacheca «Novità» (21/11/2026): the board at the top of the bell's list. */}
          {activityMode && !mini && !showSpaceSearch ? (
            <KoalaNewsActivityRow
              onOpen={() => {
                setMobileOpen(false);
                navigate(KOALA_NEWS_PATH);
              }}
            />
          ) : null}
          {(showSpaceSearch || activityMode) && !mini ? null : listLead}
          {showSpaceSearch && !mini ? (
            <SpaceSearchResults
              hits={searchHits}
              loading={searchLoading}
              error={searchError}
              onRetry={retrySearch}
              onSelect={(hit) => jumpToSearchHit(hit)}
              chatMenu={chatMenu}
              bots={bots}
            />
          ) : activityMode && !mini ? (
            <ActivityList
              bots={bots}
              groups={groups}
              toggledSections={collapsedSidebarSections}
              onToggleSection={toggleSidebarSection}
              onOpenBot={(bot) => {
                setMobileOpen(false);
                navigate(`/app/${bot.id}`);
              }}
              onOpenGroup={(group) => {
                setMobileOpen(false);
                navigate(`/app/g/${group.id}`);
              }}
              filters={activityFilters}
              onFiltersChange={setActivityFilters}
              filtersExpanded={activityFiltersExpanded}
              filtersId={activityFiltersId}
              onOpenRun={(run) => {
                setMobileOpen(false);
                if (run.groupId) navigate(`/app/g/${run.groupId}`);
                else navigate(`/app/${run.botId}`);
              }}
            />
          ) : (
            roster
          )}
        </div>
        {/* Koala fork, barra dell'owner (22/11/2026): on a phone the list's bottom fade erases
            the row its edge cuts; this key says the list goes on. */}
        {isMobile && !mini ? <KoalaMoreBelow list={koalaListRef} /> : null}
        {/* One height limit for every shelf, so open shelves never squeeze out the chat list. */}
        <div
          className={
            mini || activityMode
              ? "hidden"
              : "rk-scroll flex max-h-[40vh] shrink-0 flex-col overflow-y-auto px-2.5 pb-1"
          }
        >
          {archived}
        </div>
        <div className={mini ? "hidden" : "contents"}>
          <PasskeyOffer />
        </div>
        <ShellSidebarFooter
          mini={mini}
          user={user}
          boardEnabled={boardEnabled}
          navLinks={navLinks}
          closeMobileSidebar={() => setMobileOpen(false)}
          navigate={navigate}
          openSettings={openSettings}
          openIntegrations={openIntegrations}
          openSkills={openSkills}
          openSpaceChat={openSpaceChat}
        />
      </Sidebar>
    </>
  );
}

function ShellSidebarFooter({
  mini,
  user,
  boardEnabled,
  navLinks,
  closeMobileSidebar,
  navigate,
  openSettings,
  openIntegrations,
  openSkills,
  openSpaceChat,
}: {
  mini: boolean;
  user: User | undefined;
  boardEnabled: boolean;
  navLinks: NavLink[];
  closeMobileSidebar: () => void;
  navigate: (path: string) => void;
  openSettings: (section: SettingsSection) => void;
  openIntegrations: () => void;
  openSkills: () => void;
  openSpaceChat: (spaceId: string, path: string) => void;
}) {
  const { t, i18n } = useLingui();
  const userId = useQueryUserId();
  const { organizations, activeOrganizationId } = useOrganizations();
  const { status: billing, showPlans } = useBilling();
  const freeUntil =
    billing?.funding === "byok" &&
    billing.byokFreeUntil &&
    new Date(billing.byokFreeUntil) > new Date()
      ? billing.byokFreeUntil
      : null;
  const usage = useUsageHint();
  const [menuOpen, setMenuOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [creatingOrganization, setCreatingOrganization] = useState(false);
  const referral = billing?.referral;
  const [logOutError, setLogOutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", (message) => {
    // A failed sign-out reloads the page: reopen the menu so its error shows.
    setMenuOpen(true);
    setLogOutError(message);
  });
  const { label: userName, initial: initials } = accountDisplay(user ?? {}, t`You`);
  const day = freeUntil ? formatBillingDate(freeUntil, i18n.locale || "en") : "";
  return (
    <>
      {freeUntil && !mini ? (
        <div className="mx-2.5 flex items-center justify-between gap-2 ps-2.5 text-body text-muted-foreground">
          <span className="min-w-0 truncate">
            <Trans>Free plan ends {day}</Trans>
          </span>
          {billing?.canManage ? (
            <Button variant="outline" size="sm" onClick={showPlans}>
              <Trans>Upgrade</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}
      <SidebarFooter
        mini={mini}
        name={userName}
        initials={initials}
        image={user?.image}
        email={user?.email}
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (!open) setLogOutError(null);
        }}
        onIntegrations={() => {
          setMenuOpen(false);
          openIntegrations();
        }}
        onSkills={() => {
          setMenuOpen(false);
          openSkills();
        }}
        onBoard={
          boardEnabled
            ? () => {
                setMenuOpen(false);
                closeMobileSidebar();
                navigate("/app/board");
              }
            : undefined
        }
        links={navLinks}
        onLink={(link) => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate(`/app/x/${link.id}`);
        }}
        onSharedPages={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate("/review");
        }}
        onArtifacts={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate("/app/artifacts");
        }}
        onSettings={() => {
          setMenuOpen(false);
          openSettings("general");
        }}
        extra={
          <>
            <KoalaCompanyMenuItem
              onOpen={() => {
                setMenuOpen(false);
                openSettings("space");
              }}
            />
            {/* Koala fork, bacheca «Novità» e Guida (21/11/2026). */}
            <KoalaNewsMenuItems
              onOpenNews={() => {
                setMenuOpen(false);
                closeMobileSidebar();
                navigate(KOALA_NEWS_PATH);
              }}
              onOpenGuide={() => {
                setMenuOpen(false);
                closeMobileSidebar();
                navigate(KOALA_GUIDE_ROUTE);
              }}
            />
          </>
        }
        accountDot={<KoalaNewsDot className="-top-0.5 -right-0.5" />}
        usage={usage}
        onUsage={() => {
          setMenuOpen(false);
          openSettings("usage");
        }}
        onInvite={
          referral
            ? () => {
                setMenuOpen(false);
                setInviteOpen(true);
              }
            : undefined
        }
        onLogOut={() => {
          setLogOutError(null);
          void logOut();
        }}
        signingOut={signingOut}
        logOutError={logOutError}
        organizations={organizations}
        activeOrganizationId={activeOrganizationId}
        onSwitchOrganization={(organization) => {
          setMenuOpen(false);
          if (organization.id !== activeOrganizationId)
            void switchOrganization(userId, organization, openSpaceChat);
        }}
        onCreateOrganization={() => {
          setMenuOpen(false);
          setCreatingOrganization(true);
        }}
      />
      <CreateOrganizationDialog
        open={creatingOrganization}
        onOpenChange={setCreatingOrganization}
        openSpaceChat={openSpaceChat}
      />
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </>
  );
}
