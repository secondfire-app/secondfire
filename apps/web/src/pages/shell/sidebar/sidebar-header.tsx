import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { Bell, PanelLeft, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react";
import { IconTooltip } from "../../../components/IconTooltip";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { KoalaNewsDot } from "../../news/koala-news-entry-points";
import { useAppRail } from "../app-rail";
import { BotCreatePicker } from "../bots/bot-picker";
import { KoalaProductMark } from "../koala-look";
import type { Panel } from "../right-panel-state";

// A size class, since the Button sizes any svg without one to 16px.
const ICON = "size-4";
const TOGGLE_ICON = `${ICON} rtl:rotate-180`;
const STROKE = 1.75;

export function SidebarHeader({
  mini = false,
  createMenuOpen,
  setCreateMenuOpen,
  activityMode,
  toggleActivityMode,
  searchOpen = false,
  onSearch,
  setBotsSidebarCollapsedPref,
  bots,
  setMobileSidebarOpen,
  setPanel,
  navigate,
  setNewSpaceOpen,
  openAgentImport,
  setCreateBotOpen,
}: {
  mini?: boolean;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  activityMode: boolean;
  toggleActivityMode: () => void;
  searchOpen?: boolean;
  onSearch?: () => void;
  setBotsSidebarCollapsedPref: (collapsed: boolean) => void;
  bots: Bot[];
  setMobileSidebarOpen: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  setCreateBotOpen: (open: boolean) => void;
}) {
  const { t } = useLingui();
  const chromeKind = windowChromeKind(desktopBridge());
  const hasWindowChrome = chromeKind !== "none";
  // The rail holds the window controls from md up; the phone drawer still needs them.
  const rail = useAppRail();
  const toggleLabel = mini ? t`Show bots` : t`Minimize bots`;
  // In the icon rail the actions stack, so a label above or below covers its neighbour.
  const labelSide = mini ? "inline-end" : undefined;
  // In the rail the buttons share the bot tiles' box, so hover shapes line up.
  const railTile = mini ? "size-12 rounded-xl" : "";
  // Beside the macOS traffic lights the toggle keeps one spot in both modes, just past the rail.
  const pinnedToggle = windowChromeKind(desktopBridge()) === "darwin" && !rail;
  const toggle = (
    <IconTooltip label={toggleLabel} side={labelSide}>
      <Button
        variant="ghost"
        size="icon"
        className={`app-no-drag hidden text-muted-foreground md:inline-flex ${mini && pinnedToggle ? "fixed start-23 top-2.5 z-20" : railTile}`}
        aria-label={toggleLabel}
        data-testid={mini ? "restore-bots-sidebar" : "minimize-bots-sidebar"}
        onClick={() => setBotsSidebarCollapsedPref(!mini)}
      >
        {mini ? (
          <PanelLeft className={TOGGLE_ICON} strokeWidth={STROKE} aria-hidden="true" />
        ) : (
          <PanelLeftClose className={TOGGLE_ICON} strokeWidth={STROKE} aria-hidden="true" />
        )}
      </Button>
    </IconTooltip>
  );
  return (
    <div
      data-koala-menu-head
      className={`app-drag flex items-center ${mini ? `flex-col gap-2 px-0 pb-2 ${hasWindowChrome ? "pt-4" : "pt-2"}` : "justify-between px-[18px] pb-3 pt-4"}`}
    >
      {/* Koala: the product's mark stands where the web left an empty space; the desktop
          window keeps its controls before it. */}
      {hasWindowChrome ? (
        <span className="flex items-center gap-2">
          <WindowChrome />
          {mini ? null : (
            <KoalaProductMark agents={bots.length} onNewSpace={() => setNewSpaceOpen(true)} />
          )}
        </span>
      ) : mini ? null : (
        <KoalaProductMark agents={bots.length} onNewSpace={() => setNewSpaceOpen(true)} />
      )}
      <div
        data-koala-menu-keys
        className={`relative flex items-center ${mini ? "flex-col gap-0.5" : "gap-1"}`}
      >
        {onSearch ? (
          <IconTooltip label={t`Search`}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t`Search`}
              aria-pressed={searchOpen}
              data-testid="sidebar-search-trigger"
              data-koala-menu-key="search"
              onClick={onSearch}
              className="app-no-drag text-muted-foreground"
            >
              <Search className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </Button>
          </IconTooltip>
        ) : null}
        <IconTooltip label={t`Activity`}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Activity`}
            aria-pressed={activityMode}
            data-activity-mode={activityMode ? "on" : "off"}
            data-koala-menu-key="activity"
            onClick={toggleActivityMode}
            className={`app-no-drag relative ${activityMode ? "bg-accent text-foreground" : "text-muted-foreground"}`}
          >
            {/* A filled bell marks Activity on, so on and hovered never look alike. */}
            <Bell
              size={15}
              strokeWidth={1.8}
              fill={activityMode ? "currentColor" : "none"}
              aria-hidden="true"
            />
            {/* Koala fork, bacheca «Novità» (21/11/2026): news waits unread. */}
            <KoalaNewsDot className="top-0.5 right-0.5" />
          </Button>
        </IconTooltip>
        <IconTooltip label={toggleLabel}>
          <Button
            variant="ghost"
            size="icon-sm"
            className="app-no-drag hidden text-muted-foreground md:inline-flex"
            aria-label={toggleLabel}
            data-koala-menu-key="collapse"
            data-testid={mini ? "restore-bots-sidebar" : "minimize-bots-sidebar"}
            onClick={() => setBotsSidebarCollapsedPref(!mini)}
          >
            {mini ? (
              <PanelLeftOpen size={15} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
            )}
          </Button>
        </IconTooltip>
        <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
          <IconTooltip label={t`Create`} side={labelSide}>
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className={`app-no-drag text-muted-foreground ${railTile}`}
                />
              }
              aria-label={t`Create`}
              data-testid="create-menu-trigger"
              data-koala-menu-key="create"
            >
              <Plus className={ICON} strokeWidth={STROKE} aria-hidden="true" />
            </PopoverTrigger>
          </IconTooltip>
          {/* Unmount with the state change so the panel it opens never coexists with the menu. */}
          {createMenuOpen ? (
            <PopoverContent
              align="end"
              data-koala-glass-menu="create"
              className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
            >
              <BotCreatePicker
                bots={bots}
                onCreateBot={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setCreateBotOpen(true);
                }}
                onImportAgent={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  openAgentImport();
                }}
                onOpenBot={(id) => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  navigate(`/app/${id}`);
                }}
                onCreateGroup={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setPanel("create-group");
                }}
                onCreateSpace={() => {
                  setCreateMenuOpen(false);
                  setMobileSidebarOpen(false);
                  setNewSpaceOpen(true);
                }}
              />
            </PopoverContent>
          ) : null}
        </Popover>
      </div>
    </div>
  );
}
