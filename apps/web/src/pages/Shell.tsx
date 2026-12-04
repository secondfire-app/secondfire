import { Trans, useLingui } from "@lingui/react/macro";
import type { AgentSkillCatalogEntry, Bot, ThreadMessage, VoiceStatus } from "@rakazo/contracts";
import { DEFAULT_NEW_BOT_AVATAR_SET, hasLab } from "@rakazo/contracts";
import {
  activeThreadRuns,
  answerableAskMessageIds,
  channelMessageSender,
  chatSnoozed,
  chatUserBubbleColors,
  chatWoke,
  dismissableAskMessageIds,
  foldPeerReplies,
  groupBotsForSidebar,
  isActive,
  isRunWorking,
  newClientId,
  otherAuthor,
  workingRoutineName,
} from "@rakazo/core";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { Button } from "@rakazo/ui-web";
import { useIsMobile } from "@rakazo/ui-web/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import type { RefCallback } from "react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams } from "react-router-dom";
import { CallCard, CallReturnBar } from "../components/call/CallCard";
import { IncomingCall } from "../components/call/IncomingCall";
import { ComputerUpdateProgress } from "../components/computers/ComputerUpdateProgress";
import { KoalaAccessCreationCommand } from "../components/koala-access-create";
import { useKoalaAccessPanelLink } from "../components/koala-access-email";
import {
  KoalaAccessNotices,
  KoalaGuestAppointmentNotices,
  KoalaPracticeModelNotice,
  KoalaWriterModelNotice,
} from "../components/koala-access-notices";
import { PageLoading } from "../components/PageLoading";
import { PageViewHost } from "../components/pages/PageViewHost";
import { authClient } from "../lib/auth/auth";
import { peekBootstrapSeed } from "../lib/bootstrap";
import { setCallMinimized, startCall, useCallSession } from "../lib/calls/call-session";
import { toolActivityPreference } from "../lib/chat/tool-activity-preference";
import { composerEnterToSendPreference } from "../lib/composer/composer-enter-to-send-pref";
import type { ArtifactTarget } from "../lib/pages/artifact-open";
import { PagesProvider, usePagesForChat } from "../lib/pages/pages";
import { desktopBridge } from "../lib/platform/desktop";
import { hasOpenDialog } from "../lib/platform/has-open-dialog";
import { markAfterPaint, markOnce } from "../lib/platform/performance";
import { usePreloadRecoveryState } from "../lib/platform/preload-recovery";
import { useDesktopBadge } from "../lib/platform/use-desktop-badge";
import { botsSidebarDensityPreference } from "../lib/preferences/bots-sidebar-density-pref";
import {
  readBotsSidebarCollapsed,
  writeBotsSidebarCollapsed,
} from "../lib/preferences/bots-sidebar-pref";
import { chatPreferencesQuery, useChatPreferences } from "../lib/preferences/chat-preferences";
import {
  lastChatKey,
  lastChatOf,
  queryClient,
  spaceQueries,
  spaceSeedKey,
} from "../lib/query/query";
import type { RpcClient } from "../lib/query/rpc";
import { createSpaceRpc, selectedSpaceId } from "../lib/query/rpc";
import { SpaceRpcProvider } from "../lib/query/space-rpc";
import { errorText } from "../lib/query/user-error";
import { InboundOriginProvider } from "../lib/routines/inbound-url";
import { routineNeedsOneShotArm } from "../lib/routines/routine-draft";
import * as Away from "./away-summary/ShellAwaySummary";
import { KoalaCollaboration, useKoalaCollaborationRoute } from "./collaboration/KoalaCollaboration";
import { ConsultantCompany, useConsultantRoute } from "./consultant/ConsultantCompany";
import { KoalaGuide } from "./guide/KoalaGuide";
import { useKoalaGuideRoute } from "./guide/koala-guide-route";
import { memoryReceiptPageProps } from "./memory/koala-memory-receipt-data";
import { KoalaMemoryReviewBadge } from "./memory/koala-memory-review-badge";
import { MemoryRoutePage as MemoryPage } from "./memory/koala-memory-route";
import { KoalaNews } from "./news/KoalaNews";
import { useKoalaNewsRoute } from "./news/koala-news-data";
import { KoalaNewsTodayCard } from "./news/koala-news-entry-points";
import {
  KOALA_PROJECTS_PATH,
  KoalaPractices,
  useKoalaPracticesRoute,
} from "./practices/KoalaPractices";
import { useRailSpaceSwitch } from "./shell/app-rail";
import type { CreateBotDialogInput } from "./shell/bots/create-bot-dialog";
import type { ImportSetupTarget } from "./shell/bots/import-setup-card";
import { useTeaching } from "./shell/bots/use-teaching";
import type { ChatMenuState, ChatMenuTarget } from "./shell/chat/chat-context-menu";
import { ChatContextMenu } from "./shell/chat/chat-context-menu";
import { ChatFindBar } from "./shell/chat/chat-find-bar";
import { ChatHeader } from "./shell/chat/chat-header";
import { FALLBACK_BOT_COLOR } from "./shell/chat/chat-shared";
import { Transcript } from "./shell/chat/transcript";
import { resolveTranscriptMemberName as groupTranscriptMemberName } from "./shell/chat/transcript-member-name";
import { useChatRead } from "./shell/chat/use-chat-read";
import { useMessageJump } from "./shell/chat/use-message-jump";
import { useReadAloud } from "./shell/chat/use-read-aloud";
import { useThreadState } from "./shell/chat/use-thread-state";
import { useThreadSync } from "./shell/chat/use-thread-sync";
import { useComposerActions } from "./shell/composer/use-composer-actions";
import { useComposerModelShortcuts } from "./shell/composer/use-composer-model-shortcuts";
import { ComputerOverlay } from "./shell/computers/computer-overlay";
import { ComputerPanel } from "./shell/computers/computer-panel";
import { useComputerControls, useComputerState } from "./shell/computers/use-computer";
import { HostComputerPrompt } from "./shell/host-computer-prompt";
import { KeyboardShortcutsDialog } from "./shell/keyboard-shortcuts-dialog";
import { KoalaChatPlacesContext } from "./shell/koala-chat-actions";
import { KoalaPinnedChats, KoalaSharedChats } from "./shell/koala-chat-shelves";
import { KoalaChatViewport } from "./shell/koala-chat-viewport";
import { KoalaArchiveRow } from "./shell/koala-chats-archive";
import { KoalaChatComposer as Composer } from "./shell/koala-chats-composer";
import {
  KoalaChatsContext,
  koalaRetainedSelectedBot,
  useKoalaChats,
} from "./shell/koala-chats-data";
import { koalaScopeChatQueries, koalaScopeChatRpc } from "./shell/koala-chats-rpc";
import {
  KoalaChatRemoved,
  KoalaChatsDialogs,
  KoalaChatsEmptyAgents,
  KoalaChatWritingNotice,
} from "./shell/koala-chats-ui";
import { KoalaCheckProvider, useKoalaCheckScope } from "./shell/koala-check-scope";
import { usePersonComposerMentions as useComposerMentions } from "./shell/koala-composer-mentions";
import { ComposerModelPicker } from "./shell/koala-composer-model";
import { KoalaJohnnyChatNotice } from "./shell/koala-johnny-chat-notice";
import { KoalaOfficina } from "./shell/koala-officina";
import { koalaTableWith } from "./shell/koala-officina-parts";
import { PersonCallsProvider, usePersonCallsData } from "./shell/koala-person-calls";
import { KoalaRosterProvider } from "./shell/koala-roster";
import { KoalaTeamsSidebar } from "./shell/koala-teams";
import { rightPanelStorageKey } from "./shell/right-panel-state";
import { ShellDialogs, useShellDialogs } from "./shell/shell-dialogs";
import type { SettingsSection } from "./shell/shell-overlay-url";
import { AppOverlays, SettingsOverlays } from "./shell/shell-overlays";
import {
  cycleBotId,
  findPanelAction,
  isApplePlatform,
  useShellShortcuts,
} from "./shell/shell-shortcuts";
import { ShellSidePanel } from "./shell/side-panel";
import { ArchivedChats } from "./shell/sidebar/archived-chats";
import { focusSidebarSearch, ShellSidebar } from "./shell/sidebar/shell-sidebar";
import { BotsSidebarLayout } from "./shell/sidebar/sidebar-layout";
import { SidebarRoster } from "./shell/sidebar/sidebar-roster";
import { SnoozedChats } from "./shell/sidebar/snoozed-chats";
import { countUnreadChats, sidebarGroupsForSpaces } from "./shell/sidebar/space-sidebar";
import { useChatSnooze } from "./shell/sidebar/use-chat-snooze";
import { useMobileSidebar } from "./shell/sidebar/use-mobile-sidebar";
import { useSidebarExpansion } from "./shell/sidebar/use-sidebar-expansion";
import { useSidebarScroll } from "./shell/sidebar/use-sidebar-scroll";
import { useSidebarSearch } from "./shell/sidebar/use-sidebar-search";
import { useSnoozeClock } from "./shell/sidebar/use-snooze-clock";
import { useRosterDrop, useSpaceBootstrap, useSpaceRoster } from "./shell/sidebar/use-space-roster";
import { markShellReady, useSpaceEpoch } from "./shell/space-switch";
import { TimezonePrompt } from "./shell/timezone-prompt";
import { useBrowserNotifications } from "./shell/use-browser-notifications";
import { usePaletteActions } from "./shell/use-palette-actions";
import { useReportedUiLocale } from "./shell/use-reported-ui-locale";
import { useRightPanel, useRightPanelRestore } from "./shell/use-right-panel";
import { useRoutineEditor } from "./shell/use-routine-editor";
import { chatAlertRoute, useShellNavigation } from "./shell/use-shell-navigation";
import { useSpaceActions } from "./shell/use-space-actions";
import { useOpenSpaceChat } from "./shell/use-space-switch";

const NO_AGENT_SKILLS: AgentSkillCatalogEntry[] = [];
const NO_PROVIDERS: string[] = [];

export function ShellPage({ memory = false, awaySummary = false }: Away.ShellRoute) {
  // A new key per space switch, so nothing from the previous space survives it.
  const spaceEpoch = useSpaceEpoch();
  const sidebarScrollRef = useSidebarScroll();
  return (
    <SpaceShell
      key={spaceEpoch}
      memory={memory}
      awaySummary={awaySummary}
      sidebarScrollRef={sidebarScrollRef}
    />
  );
}

function SpaceShell({
  memory: memoryRoute,
  awaySummary,
  sidebarScrollRef,
}: Required<Away.ShellRoute> & { sidebarScrollRef: RefCallback<HTMLDivElement> }) {
  const consultantRoute = useConsultantRoute();
  const practicesRoute = useKoalaPracticesRoute();
  const collaborationRoute = useKoalaCollaborationRoute();
  // Koala fork, bacheca «Novità» e Guida (21/11/2026): two more pages in place of the chat.
  const newsRoute = useKoalaNewsRoute().active;
  const guideRoute = useKoalaGuideRoute().active;
  const memory =
    memoryRoute ||
    awaySummary ||
    consultantRoute ||
    practicesRoute ||
    collaborationRoute ||
    newsRoute ||
    guideRoute;
  const { t } = useLingui();
  const routeParams = useParams();
  const lastChatParams = useRef(routeParams);
  if (!memory) lastChatParams.current = routeParams;
  const { botId, groupId } = memory ? lastChatParams.current : routeParams;
  const [shellSpaceId] = useState(selectedSpaceId);
  const [baseRpc] = useState(() => createSpaceRpc(shellSpaceId));
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  // Held from the first render, so Cmd/Ctrl+N works before the sidebar has data.
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  // A revisited space, or the shell reopened from another page, starts from what it showed
  // last time while its fresh bootstrap loads.
  const [{ seed, startChat }] = useState(() => {
    const primed = peekBootstrapSeed(botId);
    if (primed) return { seed: primed, startChat: undefined };
    const cached = queryClient.getQueryData(spaceSeedKey(userId ?? null, shellSpaceId));
    const lastChat = queryClient.getQueryData(lastChatKey(userId ?? null, shellSpaceId));
    return {
      seed: cached,
      startChat: botId || groupId || memory ? undefined : lastChatOf(cached, lastChat),
    };
  });
  const {
    navigate,
    navigationRevision,
    overlayRevision,
    alive,
    searchParams,
    setSearchParams,
    searchParamsRef,
    redirectKeepingOverlay,
    overlay,
    setOverlay,
  } = useShellNavigation();
  const chatThreadId = searchParams.get("chat") ?? undefined;
  const rpc = useMemo(
    () => koalaScopeChatRpc(baseRpc, botId, chatThreadId),
    [baseRpc, botId, chatThreadId],
  );
  const queries = useMemo(
    () =>
      koalaScopeChatQueries(
        spaceQueries(userId ?? null, shellSpaceId),
        rpc,
        userId ?? null,
        shellSpaceId,
        chatThreadId,
      ),
    [rpc, userId, shellSpaceId, chatThreadId],
  );
  const roster = useSpaceRoster({
    rpc,
    seed,
    navigate,
    redirectKeepingOverlay,
    preserveRoute: memory || Boolean(chatThreadId),
  });
  const {
    groups,
    setGroups,
    groupsRef,
    bots,
    setBots,
    botsRef,
    botSections,
    spaces,
    setSpaces,
    firstBotDue,
    archivedBots,
    archivedGroups,
    initialBotsLoaded,
    initialLoadFailed,
    bootstrapMe,
    setBootstrapMe,
    refreshBots,
  } = roster;
  const memoryProps = memoryReceiptPageProps(rpc, roster, navigate);
  // Koala fork, team (21/11/2026): every agent's face, for the teams' overlapped koalas.
  const teamFaceBots = useMemo(
    () => [...bots, ...spaces.flatMap((space) => space.bots)],
    [bots, spaces],
  );
  // Koala fork, chat nella barra: the sections and agents a chat's actions and shelves need.
  const koalaChatPlaces = useMemo(
    () => ({ sections: botSections, bots: teamFaceBots }),
    [botSections, teamFaceBots],
  );
  const snoozeNow = useSnoozeClock([
    ...bots,
    ...groups,
    ...spaces.flatMap((space) => [...space.bots, ...space.groups]),
  ]);
  const snooze = useChatSnooze({
    rpc,
    openSpaceId: bootstrapMe?.spaceId,
    setBots,
    setGroups,
    setSpaces,
    refreshBots,
  });
  const { collapsedSidebarSections, toggleSidebarSection } = useSidebarExpansion(userId);
  // Read while rendering, so returning to chats does not animate the sidebar shut.
  const [botsSidebarCollapsed, setBotsSidebarCollapsed] = useState(() =>
    readBotsSidebarCollapsed(userId),
  );
  const [sidebarCollapsedFor, setSidebarCollapsedFor] = useState(userId);
  if (sidebarCollapsedFor !== userId) {
    setSidebarCollapsedFor(userId);
    setBotsSidebarCollapsed(readBotsSidebarCollapsed(userId));
  }
  const search = useSidebarSearch({ rpc, navigate });
  const { data: me } = useQuery({
    ...chatPreferencesQuery(queries, userId),
    placeholderData: bootstrapMe && bootstrapMe.userId === userId ? bootstrapMe : undefined,
  });
  const chatPreferences = useChatPreferences(me?.chatPreferences);
  const enterToSend = composerEnterToSendPreference.use();
  const showToolActivity = toolActivityPreference.use();
  const thread = useThreadState(chatPreferences.streamReplies);
  const { snapshot } = thread;
  const botsSidebarDensity = botsSidebarDensityPreference.use();
  const rightPanel = useRightPanel({ searchParams, setSearchParams });
  const { panel, setPanel, modelFocusRequest, setModelFocusRequest } = rightPanel;
  const [peerConversation, setPeerConversation] = usePreloadRecoveryState<{
    peerBotId: string;
    peerBotName: string;
  } | null>("peerConversation", null);
  const agentSkillsQuery = useQuery(queries.agentSkills.list.queryOptions());
  const agentSkills = agentSkillsQuery.data ?? NO_AGENT_SKILLS;
  const refreshAgentSkills = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queries.agentSkills.list.queryKey() });
  }, [queries]);

  const messagingStatus = useQuery({
    ...queries.messaging.status.queryOptions(),
    enabled: Boolean(session.data?.user),
  }).data;
  const messagingSurfaceEnabled = messagingStatus?.enabled ?? false;
  const messagingProviders = messagingStatus?.providers ?? NO_PROVIDERS;
  const call = useCallSession();
  /** Calls a bot, or opens voice settings first when no voice is connected. */
  const callBot = (bot: Bot) => {
    if (!bootstrapMe?.phoneCallsEnabled) return;
    if (!voiceStatus?.ready) {
      openSettings("voice");
      return;
    }
    startCall({
      botId: bot.id,
      botName: bot.name,
      botColor: bot.color,
      botAvatarSet: bot.avatarSet,
      koalaAppearance: bot.koalaAppearance,
      transcribe: voiceStatus ? Boolean(voiceStatus.transcribe) : undefined,
    });
  };
  const voiceStatus: VoiceStatus | null =
    useQuery(queries.voice.status.queryOptions()).data ?? null;
  const { mobileSidebarOpen, setMobileSidebarOpen, swipeHandlers } = useMobileSidebar();
  const isMobileSidebar = useIsMobile();
  const [panelCoversChat, setPanelCoversChat] = useState(false);
  const [panelOverlays, setPanelOverlays] = useState(false);
  const pages = usePagesForChat();
  const miniSidebar = botsSidebarCollapsed && !isMobileSidebar;
  const [botMenu, setBotMenu] = useState<ChatMenuTarget | null>(null);
  const closeBotMenu = useCallback(() => setBotMenu(null), []);
  const currentSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId ?? null;
  // null: settings follow the space the app is showing.
  const settingsSpaceId = overlay?.kind === "settings" ? overlay.spaceId : null;
  const settingsSpace =
    spaces.find((space) => space.id === (settingsSpaceId ?? currentSpaceId)) ?? null;
  // Never fall back to another space's settings when the edited space goes away.
  const settingsSpaceGone = initialBotsLoaded && settingsSpaceId !== null && !settingsSpace;
  useEffect(() => {
    if (settingsSpaceGone) setOverlay(null);
  }, [settingsSpaceGone]);
  // The app menu owns Cmd+, because macOS takes it before the page sees a keydown.
  const openSettingsRef = useRef(openSettings);
  openSettingsRef.current = openSettings;
  useEffect(() => desktopBridge()?.settings?.onOpen(() => openSettingsRef.current("general")), []);

  const koalaChats = useKoalaChats({
    rpc: baseRpc,
    queries,
    enabled: Boolean(userId) && !consultantRoute,
    botId: botId ?? snapshot?.botId ?? undefined,
    threadId: groupId
      ? undefined
      : (chatThreadId ?? (snapshot && snapshot.botId === botId ? snapshot.threadId : undefined)),
    onSelect: (id, chat) => {
      setMobileSidebarOpen(false);
      navigate(`/app/${id}?chat=${encodeURIComponent(chat)}`);
    },
    onRevoked: () => {
      thread.commitSnapshot(null);
      thread.resetHistory();
    },
    onExit: () => {
      thread.commitSnapshot(null);
      navigate("/app");
    },
  });
  const retainedBot = koalaRetainedSelectedBot(koalaChats, shellSpaceId, botId);
  const inGroup = Boolean(groupId);
  const chatPanelOpen = inGroup
    ? panel === "group-settings"
    : panel === "computer" ||
      panel === "routines" ||
      panel === "pages" ||
      panel === "checks" ||
      panel === "settings" ||
      panel === "routine";
  // Until the route names the chat reopened from cache, that chat stands in for it.
  const routeChat = botId || groupId ? undefined : startChat;
  const active =
    inGroup || routeChat?.groupId
      ? undefined
      : (bots.find((b) => b.id === (botId ?? routeChat?.botId)) ??
        retainedBot ??
        // With no chat named, open one that's in the list, not a snoozed one.
        bots.find((b) => !chatSnoozed(b, snoozeNow)) ??
        bots[0]);
  const selectBot = useCallback(
    (id: string) => {
      setMobileSidebarOpen(false);
      navigate(`/app/${id}`);
    },
    [navigate, setMobileSidebarOpen],
  );
  const userBubble = useMemo(
    () => (active ? chatUserBubbleColors(active.color, active.id) : undefined),
    [active?.color, active?.id],
  );
  const activeGroup = groups.find((group) => group.id === groupId);
  const activeBotId = useRef<string | undefined>(inGroup ? undefined : active?.id);
  activeBotId.current = inGroup ? undefined : active?.id;
  const activeGroupId = useRef<string | undefined>(groupId);
  activeGroupId.current = groupId;
  const computerState = useComputerState({ rpc, panel, activeId: active?.id, activeBotId });
  const { computer, computerOpen, setComputerOpen, booting, commitComputer } = computerState;
  const [cleaningUpDisk, setCleaningUpDisk] = useState(false);
  useEffect(() => {
    if (!retainedBot && !koalaChats.removed) return;
    setPanel(null);
    setComputerOpen(false);
    commitComputer(null);
    thread.setRoutines([]);
    thread.setTaughtSkills([]);
  }, [retainedBot?.id, koalaChats.removed]);
  const dismissDiskWarning = (botId: string) => {
    const current = computerState.computerRef.current;
    if (current?.botId === botId) commitComputer({ ...current, diskFullPercent: undefined });
    const cached = computerState.computerCacheRef.current.get(botId)?.computer;
    if (cached)
      computerState.cacheComputerFor(botId, {
        computer: { ...cached, diskFullPercent: undefined },
      });
    return rpc.computer.dismissDiskWarning({ botId }).catch(() => undefined);
  };
  useReportedUiLocale(rpc, bootstrapMe?.locale);
  const cycleBots = useMemo(
    () =>
      groupBotsForSidebar(
        bots.filter((bot) => !chatSnoozed(bot, snoozeNow)),
        botSections,
      ).flatMap((group) => group.bots),
    [bots, botSections, snoozeNow],
  );
  const dialogs = useShellDialogs();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const findInputRef = useRef<HTMLInputElement>(null);
  const chatColumnRef = useRef<HTMLDivElement>(null);
  // Matches belong to the chat they were found in.
  useEffect(() => setFindOpen(false), [botId, groupId]);
  const quoteShortcutRef = useRef<(() => boolean) | null>(null);
  const registerQuoteShortcut = useCallback((handler: (() => boolean) | null) => {
    quoteShortcutRef.current = handler;
  }, []);
  const focusComposer = useCallback(() => {
    const composer = document.querySelector<HTMLTextAreaElement>(
      'textarea[name="chat-message"]:not(:disabled)',
    );
    composer?.focus();
    return Boolean(composer);
  }, []);
  useShellShortcuts({
    enabled: !memory,
    run: (shortcut) => {
      switch (shortcut.type) {
        case "command-menu":
          dialogs.setCommandPaletteOpen((open) => !open);
          return true;
        case "new":
          setCreateMenuOpen(true);
          return true;
        case "shortcuts":
          setShortcutsOpen((open) => !open);
          return true;
        case "back":
        case "forward":
          void navigate(shortcut.type === "back" ? -1 : 1);
          return true;
      }
      // The full-screen computer covers the sidebar and takes the keyboard.
      if (computerOpen) return false;
      if (shortcut.type === "toggle-sidebar") {
        if (isMobileSidebar) setMobileSidebarOpen((open) => !open);
        else setBotsSidebarCollapsedPref(!botsSidebarCollapsed);
        return true;
      }
      if (shortcut.type === "search") {
        if (isMobileSidebar) setMobileSidebarOpen(true);
        else if (botsSidebarCollapsed) setBotsSidebarCollapsedPref(false);
        search.setSearchOpen(true);
        focusSidebarSearch();
        return true;
      }
      // The open model list is a dialog too, but its own chords still close it or step its thinking.
      if (
        (shortcut.type === "model-picker" || shortcut.type === "thinking-level") &&
        modelShortcuts.open
      ) {
        return modelShortcuts.run(shortcut.type);
      }
      // The command menu picks its own Cmd/Ctrl+1–9 from what it lists.
      if (hasOpenDialog(document, true)) return false;
      switch (shortcut.type) {
        case "new-group":
          // A space without bots has nobody to add, and the side panel needs a chat to open in.
          if (!active && !activeGroup) return false;
          setPanel("create-group");
          return true;
        case "integrations":
          setOverlay({ kind: "integrations" });
          return true;
        case "chat-panel":
          // A form in the side panel (a new group, an import) keeps its unsaved input.
          if (panel && !chatPanelOpen) return false;
          return toggleChatPanel();
        case "focus-composer":
          return focusComposer();
        case "model-picker":
        case "thinking-level":
          return modelShortcuts.run(shortcut.type);
        case "quote-selection":
          if (mobileSidebarOpen || (isMobileSidebar && panel)) return false;
          return quoteShortcutRef.current?.() ?? false;
        case "find":
          if (!active && !activeGroup) return false;
          // The drawer makes the chat inert and a side panel can cover it, so either would hide
          // the bar. A panel holding a form keeps its input instead.
          {
            const action = findPanelAction(
              isMobileSidebar || panelOverlays,
              !!panel,
              chatPanelOpen,
            );
            if (action === "refuse") return false;
            if (action === "close-panel") setPanel(null);
          }
          setMobileSidebarOpen(false);
          setFindOpen(true);
          // A bar already open may have lost focus; a new one focuses itself as it mounts.
          requestAnimationFrame(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          });
          return true;
      }
      const botId =
        shortcut.type === "bot"
          ? cycleBots[shortcut.index]?.id
          : cycleBotId(cycleBots, active?.id, shortcut.type === "next-bot" ? 1 : -1);
      if (!botId) return false;
      selectBot(botId);
      return true;
    },
    onTyping: () => {
      if (computerOpen || hasOpenDialog(document, true)) return;
      focusComposer();
    },
  });
  function toggleChatPanel() {
    if (chatPanelOpen) setPanel(null);
    else if (inGroup) setPanel("group-settings");
    else if (active) {
      setPanel(rightPanel.lastBotTab);
      // Refresh run/computer so Take control isn't stuck on a stale busyBotName.
      void refreshThread(active.id).catch(() => undefined);
    } else return false;
    return true;
  }
  const openSpaceChatRef = useRef<(spaceId: string, path: string) => void>(() => {});
  const rosterSignals = useSpaceBootstrap({
    preserveRoute: memory || Boolean(chatThreadId),
    rpc,
    roster,
    thread,
    commitComputer,
    userId,
    shellSpaceId,
    seed,
    startChat,
    botId,
    groupId,
    chat: groupId ? { groupId } : active ? { botId: active.id } : undefined,
    navigate,
    redirectKeepingOverlay,
    openSpaceChat: openSpaceChatRef,
  });
  const { notifyBrowserForEvent, flushPendingBrowserNotifications } = useBrowserNotifications(
    bots,
    botsRef,
    {
      rpc,
      activeBotId,
      activeGroupId,
      notificationSounds: me?.chatPreferences?.notificationSounds,
      openChat: (alert) => {
        setMobileSidebarOpen(false);
        navigate(chatAlertRoute(alert));
      },
      meId: userId,
      groupsRef,
      roster: rosterSignals,
    },
  );
  const { speakingMessageId, speakMessage, callHoldsSpeaker } = useReadAloud({
    active,
    snapshot,
    callBotId: call?.botId,
    activeBotId,
    openVoiceSettings: () => openSettings("voice"),
  });
  const read = useChatRead({
    chatThreadId,
    enabled: !memory,
    rpc,
    active,
    groupId,
    activeGroup,
    setBots,
    setGroups,
  });
  // A chat that wakes while it is open is already seen: read it, which ends the snooze.
  const openChatWoke = active
    ? chatWoke(active, snoozeNow)
    : activeGroup
      ? chatWoke(activeGroup, snoozeNow)
      : false;
  useEffect(() => {
    if (!openChatWoke) return;
    if (groupId) read.markGroupReadOnReply(groupId);
    else if (active) read.markBotReadIfVisible(active.id);
  }, [openChatWoke]);
  const {
    refreshThread,
    refreshGroupThread,
    refreshThreadRef,
    refreshGroupThreadRef,
    refreshActiveThread,
    loadOlder,
    loadingOlder,
    terminalRunReceipts,
  } = useThreadSync({
    chatThreadId,
    rpc,
    queries,
    thread,
    computerState,
    seed,
    active,
    inGroup,
    groupId,
    activeGroup,
    activeBotId,
    activeGroupId,
    botsRef,
    searchParamsRef,
    refreshBots,
    notifyBrowserForEvent,
    markBotReadIfVisible: read.markBotReadIfVisible,
    markGroupReadOnReply: read.markGroupReadOnReply,
    meId: userId,
  });
  const {
    editorProps: routineEditorProps,
    deleteDialogProps: deleteRoutineDialogProps,
    editingRoutine,
    restoreRoutine,
    editRoutine,
    startRoutine,
    resetRoutineTarget,
    leaveRoutine,
    addSkillRoutine,
  } = useRoutineEditor({
    rpc,
    active,
    activeBotId,
    timezone: bootstrapMe?.timezone,
    inboundOrigin: bootstrapMe?.inboundOrigin,
    setBots,
    refreshThread,
    openGroup: (id) => navigate(`/app/g/${id}`),
    setPanel,
    messageProviders: messagingProviders,
  });
  // Until this visit's read lands, a bot shows the routines and skills it had last time.
  const cachedRoutines =
    inGroup || !active || thread.routinesBotId === active.id
      ? undefined
      : queryClient.getQueryData(queries.routines.list.queryKey({ input: { botId: active.id } }));
  // The on/off choice still to send for each routine whose switch was just pressed.
  const routineToggles = useRef(new Map<string, boolean>());
  const activeRoutines =
    inGroup || !active
      ? []
      : thread.routinesBotId === active.id
        ? thread.routines
        : (cachedRoutines ?? []);
  // A bot opened for the first time has no routines to show yet, which is not the same as none.
  const routinesLoaded =
    !active || inGroup || thread.routinesBotId === active.id || cachedRoutines !== undefined;
  const activeTaughtSkills = !active
    ? []
    : thread.taughtSkillsBotId === active.id
      ? thread.taughtSkills
      : (queryClient.getQueryData(queries.skills.list.queryKey({ input: { botId: active.id } })) ??
        []);
  const recordingSkill = activeTaughtSkills.find((skill) => skill.status === "recording") ?? null;
  const modelShortcuts = useComposerModelShortcuts({
    botId: inGroup ? undefined : active?.id,
    enabled: chatPreferences.composerModelPicker && !recordingSkill,
  });

  const sidebarSpaces = useMemo(
    () =>
      spaces.length > 0
        ? spaces.map((space) =>
            space.id === bootstrapMe?.spaceId ? { ...space, bots, groups, botSections } : space,
          )
        : bootstrapMe
          ? [
              {
                id: bootstrapMe.spaceId,
                name: "Personal",
                isDefault: true,
                hasContent: true,
                canRename: false,
                canDelete: false,
                bots,
                groups,
                botSections,
              },
            ]
          : [],
    [bootstrapMe, botSections, bots, groups, spaces],
  );
  const sidebarGroups = useMemo(
    () =>
      sidebarGroupsForSpaces(
        sidebarSpaces,
        miniSidebar ? "" : search.query,
        { pinned: t`Pinned`, unassigned: t`Unassigned` },
        snoozeNow,
      ),
    [sidebarSpaces, search.query, miniSidebar, t, snoozeNow],
  );
  // The Dock badge ignores the roster search box: a filter must not hide unread chats.
  const unreadChatCount = useMemo(
    () => countUnreadChats(sidebarGroupsForSpaces(sidebarSpaces, "", undefined, snoozeNow)),
    [sidebarSpaces, snoozeNow],
  );
  useDesktopBadge(userId ? unreadChatCount : 0);
  const openSpaceChat = useOpenSpaceChat({
    bootstrapSpaceId: bootstrapMe?.spaceId,
    userId,
    navigate,
    navigationRevision,
    overlayRevision,
    closeMobileSidebar: () => setMobileSidebarOpen(false),
    beginSpaceSwitch: roster.beginSpaceSwitch,
  });
  useLayoutEffect(() => {
    openSpaceChatRef.current = openSpaceChat;
  }, [openSpaceChat]);
  useRailSpaceSwitch(openSpaceChat);

  const activeSnapshot = inGroup
    ? snapshot?.groupId === groupId
      ? snapshot
      : null
    : !koalaChats.removed &&
        snapshot &&
        snapshot.botId === active?.id &&
        (!chatThreadId || snapshot.threadId === chatThreadId)
      ? snapshot
      : null;
  const personCalls = usePersonCallsData({
    userId,
    spaceId: shellSpaceId,
    snapshot: activeSnapshot,
    roster: sidebarGroups,
  });
  const currentRuns = activeThreadRuns(activeSnapshot);
  const answerableAskIds = useMemo(
    () => answerableAskMessageIds(activeSnapshot, userId),
    [activeSnapshot, userId],
  );
  const dismissableAskIds = useMemo(
    () => dismissableAskMessageIds(activeSnapshot, userId),
    [activeSnapshot, userId],
  );
  const workingRuns = currentRuns.filter((run) => isRunWorking(run.status));
  const transcriptRunning = workingRuns.length > 0;
  const composerRunning = currentRuns.some((run) => isActive(run.status));
  const transcript = useMemo(
    () => foldPeerReplies(activeSnapshot?.messages ?? [], { includePeerReceipts: true }),
    [activeSnapshot?.messages],
  );
  const transcriptArtifactTarget = useMemo<ArtifactTarget>(
    () =>
      inGroup ? { groupId: groupId ?? "" } : { botId: active?.id ?? "", threadId: chatThreadId },
    [active?.id, groupId, inGroup, chatThreadId],
  );
  const transcriptMembers = activeSnapshot?.members ?? activeGroup?.members;
  const koalaChecks = useKoalaCheckScope({
    rightPanel,
    inGroup,
    navigate,
    userId,
    spaceId: bootstrapMe?.spaceId,
    activeBotId: active?.id,
    botName: (id) =>
      bots.find((bot) => bot.id === id)?.name ??
      transcriptMembers?.find((member) => member.botId === id)?.name,
  });
  const resolveTranscriptBot = useCallback(
    (botId: string) => {
      const bot = bots.find((candidate) => candidate.id === botId);
      if (bot) return bot;
      return transcriptMembers?.find((member) => member.botId === botId);
    },
    [bots, transcriptMembers],
  );
  const workingBots: GroupAvatarMember[] = workingRuns.map((run) => {
    const bot = resolveTranscriptBot(run.botId);
    return {
      botId: run.botId,
      color: bot?.color ?? FALLBACK_BOT_COLOR,
      avatarSet: bot?.avatarSet,
      koalaAppearance: bot?.koalaAppearance,
      name: bot?.name,
      status: run.status,
    };
  });
  const resolveTranscriptMemberName = useCallback(
    (botId: string | undefined) =>
      groupTranscriptMemberName({
        botId,
        members: transcriptMembers,
        bots,
        archivedBots,
      }) ??
      // Koala fork, agenti nella chat: in a chat with one agent, an added agent's messages say
      // who wrote them; the chat's own agent keeps no header, as before.
      (!inGroup && botId && botId !== active?.id
        ? bots.find((bot) => bot.id === botId)?.name
        : undefined),
    [archivedBots, bots, transcriptMembers, inGroup, active?.id],
  );
  const composerMentions = useComposerMentions({
    rpc,
    userId,
    // Koala: a first session has no stored Space yet; the people list for "@" then uses the Space the server opened.
    spaceId: shellSpaceId ?? currentSpaceId,
    queries,
    bots,
    groups,
    inGroup,
    groupId,
    integrationsOpen: overlay?.kind === "integrations",
    initialBotsLoaded,
    johnnyFirst: bootstrapMe?.koalaJohnnyEnabled === true,
    // Koala fork, nome e ruolo: the open chat's team, for «Nel team» and «Tutto il team».
    koalaChats: groupId ? null : koalaChats,
  });
  const { composerMentionTargets, footerLogos, setFooterLogos } = composerMentions;
  // Not while the shell is leaving: a roster with nothing anywhere is on its way to onboarding,
  // and a reopened group chat is on its way to that group.
  const showNewBotPrompt =
    initialBotsLoaded &&
    bots.length === 0 &&
    !activeGroup &&
    !routeChat?.groupId &&
    (groups.length > 0 ||
      archivedBots.length > 0 ||
      archivedGroups.length > 0 ||
      spaces.some((space) => space.hasContent) ||
      // Someone who has chatted before, in a new organization: nothing is on its way to them.
      !firstBotDue);
  const shellReady =
    initialBotsLoaded &&
    (inGroup
      ? Boolean(activeGroup && activeSnapshot)
      : bots.length === 0 || Boolean(active && activeSnapshot));

  useLayoutEffect(() => {
    if (initialBotsLoaded) {
      markOnce("rk:renderer:bots-committed");
      markAfterPaint("rk:renderer:bots-painted");
    }
    if (active && snapshot?.botId === active.id) {
      markOnce("rk:renderer:thread-committed");
      markAfterPaint("rk:renderer:thread-painted");
    }
    if (shellReady) {
      markShellReady();
      markOnce("rk:renderer:shell-ready");
      markAfterPaint("rk:renderer:shell-painted");
    }
  }, [active, initialBotsLoaded, shellReady, snapshot?.botId]);

  const { scrollRequest, clearScrollRequest, jumpToReplyMessage } = useMessageJump({
    rpc,
    queries,
    thread,
    commitComputer,
    transcript,
    active,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    searchParams,
    setSearchParams,
    setPanel,
    setPanelState: rightPanel.setPanelState,
    editRoutine,
    resetRoutineTarget,
  });
  const computerControls = useComputerControls({
    rpc,
    state: computerState,
    panel,
    active,
    bots,
    botsRef,
    activeBotId,
    activeGroupId,
    runStatus: snapshot?.run?.status,
    sandboxProvider: bootstrapMe?.sandboxProvider,
    refreshThread,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    onUpgrade: () => openSettings("billing"),
    onSendError: (message) => composer.setSendError(message),
  });
  const { computerBot, openComputer } = computerControls;
  const composer = useComposerActions({
    chatThreadId,
    rpc,
    pageSession: pages.session,
    activeId: active?.id,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    botsRef,
    bootstrapMe,
    activeSnapshot,
    navigate,
    refreshBots,
    refreshThreadRef,
    refreshGroupThreadRef,
    updateSnapshot: thread.updateSnapshot,
    terminalRunReceipts,
    computerRef: computerState.computerRef,
    commitComputer,
    clearReadBoundary: read.clearReadBoundary,
    flushPendingBrowserNotifications,
  });
  const { sending, sendError, stopRun } = composer;
  function openChatSettings(kind: "bot" | "group", id: string) {
    const destKey =
      userId && bootstrapMe?.spaceId
        ? rightPanelStorageKey(userId, bootstrapMe.spaceId, kind, id)
        : null;
    rightPanel.openPanelInChat(destKey, kind === "bot" ? "settings" : "group-settings", () =>
      navigate(kind === "bot" ? `/app/${id}` : `/app/g/${id}`),
    );
  }

  const replyAuthor = (message: ThreadMessage) =>
    message.role === "user"
      ? (otherAuthor(message.author, userId)?.name ??
        channelMessageSender(message.blocks) ??
        t`You`)
      : (resolveTranscriptMemberName(message.botId) ?? active?.name ?? t`Bot`);
  const replyTargetName = composer.replyTarget ? replyAuthor(composer.replyTarget) : undefined;
  useRightPanelRestore({
    rightPanel,
    userId,
    spaceId: bootstrapMe?.spaceId,
    inGroup,
    panelTarget: inGroup ? activeGroup?.id : active?.id,
    activeId: active?.id,
    routines: thread.routines,
    routinesBotId: thread.routinesBotId,
    searchParams,
    editingRoutineId: editingRoutine?.id,
    restoreRoutine,
    leaveRoutine,
  });
  const rosterDrop = useRosterDrop({
    rpc,
    bots,
    reorderRosterBot: roster.reorderRosterBot,
    refreshBots,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    activeGroupId,
    setSendError: composer.setSendError,
  });

  const openBot = useCallback((id: string) => navigate(`/app/${id}`), [navigate]);
  useKoalaAccessPanelLink((id) => {
    openBot(id);
    setPanel("settings");
  });
  // An import's setup checklist re-checks on each thread refresh, so refresh once setup closes.
  const importSetupOpen = useRef(false);
  useEffect(() => {
    if (!importSetupOpen.current || overlay || searchParams.has("routine")) return;
    importSetupOpen.current = false;
    void refreshActiveThread();
  }, [overlay, searchParams, refreshActiveThread]);
  const setOverlayRef = useRef(setOverlay);
  useLayoutEffect(() => {
    setOverlayRef.current = setOverlay;
  }, [setOverlay]);
  const replyToMessage = useCallback(
    (message: ThreadMessage) => {
      composer.replyToMessage(message);
      // Koala, rispondere dal telefono: a drag of the bubble replies with no key to take the
      // focus from, and a phone opens its keyboard only inside the touch itself.
      focusComposer();
    },
    [composer.replyToMessage, focusComposer],
  );
  const quoteMessage = useCallback(
    (message: ThreadMessage, quote: string, fromSheet = false) => {
      if (
        computerOpen ||
        mobileSidebarOpen ||
        (isMobileSidebar && panel) ||
        // Koala: the phone's «Seleziona testo» is itself a sheet, closing as it quotes.
        (!fromSheet && hasOpenDialog(document, true))
      )
        return;
      composer.addQuote(message, quote);
      focusComposer();
    },
    [composer.addQuote, focusComposer, computerOpen, mobileSidebarOpen, isMobileSidebar, panel],
  );
  const markMessageUnread = useCallback(
    (message: ThreadMessage) => {
      if (groupId) read.markGroupUnreadFrom(groupId, message.id);
      else if (active?.id) void read.markBotUnread(active.id, message.id).catch(() => undefined);
    },
    [active?.id, groupId, read.markBotUnread, read.markGroupUnreadFrom],
  );
  const openPeerMessages = useCallback(
    (peer: { peerBotId: string; peerBotName: string }) => {
      setPeerConversation(peer);
    },
    [setPeerConversation],
  );
  const openAgentImport = useCallback(() => setOverlayRef.current({ kind: "import" }), []);
  const openImportSetup = useCallback(
    (target: ImportSetupTarget) => {
      importSetupOpen.current = true;
      if (target.kind === "models")
        setOverlayRef.current({ kind: "settings", section: "models", spaceId: null });
      else if (target.kind === "mcp")
        setOverlayRef.current({ kind: "mcp", serverId: target.serverId });
      else {
        setSearchParams((current) => {
          const next = new URLSearchParams(current);
          next.set("routine", target.routineId);
          return next;
        });
      }
    },
    [setSearchParams],
  );
  const { teachBusy, stopTeaching, refreshActiveTeaching } = useTeaching({
    rpc,
    queries,
    thread,
    activeBotId,
    refreshThreadRef,
    closeComputer: () => setComputerOpen(false),
  });

  function setBotsSidebarCollapsedPref(collapsed: boolean) {
    setBotsSidebarCollapsed(collapsed);
    writeBotsSidebarCollapsed(userId, collapsed);
  }

  function openSettings(section: SettingsSection = "general", spaceId: string | null = null) {
    setOverlay({ kind: "settings", section, spaceId });
  }

  // Space-scoped sections bind their own rpc client to this space, so another
  // space's settings open in place without switching the app or reloading.
  function openSpaceSettings(spaceId: string) {
    openSettings("space", spaceId);
  }

  const paletteActions = usePaletteActions({
    me: bootstrapMe,
    messagingEnabled: messagingSurfaceEnabled,
    onNewBot: () => dialogs.setCreateBotOpen(true),
    onNewGroup: () => setPanel("create-group"),
    onNewSpace: () => dialogs.setNewSpaceOpen(true),
    onShortcuts: () => setShortcutsOpen(true),
    setOverlay,
    openSettings,
  });
  const { renameSpace, removeSpace, leftSpace } = useSpaceActions({
    rpc,
    alive,
    setSpaces,
    refreshBots,
    bootstrapMe,
    closePanel: () => setPanel(null),
  });

  function openCreatedBot(bot: Bot) {
    roster.addCreatedBot(bot);
    navigate(`/app/${bot.id}`);
    setPanel(null);
  }

  async function createBot(input: CreateBotDialogInput, client: RpcClient) {
    const isFirstBot = botsRef.current.length === 0;
    const bot = await client.bots.create({ ...input, notifyOnFinish: true });
    openCreatedBot(bot);
    dialogs.setCreateBotOpen(false);
    await composer.startFocusPrompt(bot.id, isFirstBot);
    await refreshBots().catch(() => undefined);
  }

  const contextBot =
    botMenu?.kind === "bot" ? bots.find((bot) => bot.id === botMenu.id) : undefined;
  const contextGroup =
    botMenu?.kind === "group" ? groups.find((group) => group.id === botMenu.id) : undefined;
  const botMenuContent =
    contextBot || contextGroup ? (
      <ChatContextMenu
        rpc={rpc}
        bot={contextBot}
        group={contextGroup}
        sections={botSections}
        spaceId={bootstrapMe?.spaceId}
        onClose={closeBotMenu}
        refreshBots={refreshBots}
        read={read}
        snooze={snooze}
        dialogs={dialogs}
        openChatSettings={openChatSettings}
        navigate={navigate}
      />
    ) : null;
  const chatMenu: ChatMenuState = {
    menu: botMenu,
    setMenu: setBotMenu,
    content: botMenuContent,
    // Search can list a chat the roster doesn't hold; it has no menu to show.
    has: (target) =>
      target.kind === "bot"
        ? bots.some((bot) => bot.id === target.id)
        : groups.some((group) => group.id === target.id),
  };
  const shell = (
    <BotsSidebarLayout
      userId={userId}
      collapsed={botsSidebarCollapsed}
      onCollapsedChange={setBotsSidebarCollapsedPref}
      onPreviewCollapsedChange={setBotsSidebarCollapsed}
      computerOpen={computerOpen}
      data-testid="shell-root"
      data-ready={shellReady}
      className="relative flex h-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground/90 [&[data-resizing-sidebar]_*[data-slot=sidebar-gap]]:transition-none [&[data-resizing-sidebar]_*[data-slot=sidebar-container]]:transition-none"
      {...swipeHandlers}
    >
      <ComputerUpdateProgress
        onCompleted={() => {
          if (active) void refreshThread(active.id);
        }}
      />
      {bootstrapMe !== undefined ? (
        <HostComputerPrompt initialMe={bootstrapMe ?? undefined} onMeUpdated={setBootstrapMe} />
      ) : null}
      {userId && bootstrapMe ? (
        <TimezonePrompt
          key={userId}
          userId={userId}
          timezone={bootstrapMe.timezone}
          onSaved={(me, adopted) =>
            setBootstrapMe((prev) =>
              // An adoption only fills an empty zone, so it never replaces a newer pick.
              !prev
                ? me
                : adopted && prev.timezone != null
                  ? prev
                  : { ...prev, timezone: me.timezone },
            )
          }
        />
      ) : null}
      <ShellSidebar
        scrollRef={sidebarScrollRef}
        memoryEnabled={bootstrapMe?.memorySheetsEnabled === true}
        memoryActive={memoryRoute}
        memoryBadge={
          bootstrapMe?.memorySheetsEnabled === true ? <KoalaMemoryReviewBadge /> : undefined
        }
        awaySummaryCard={
          <>
            <Away.ShellAwaySummary card {...{ navigate, setMobileSidebarOpen }} />
            <ConsultantCompany card {...{ navigate, setMobileSidebarOpen }} />
            {/* Koala fork, Officina (23/11/2026): the tables Johnny follows, above «Approvazioni». */}
            {miniSidebar ? null : (
              <KoalaChatPlacesContext.Provider value={koalaChatPlaces}>
                <KoalaOfficina />
              </KoalaChatPlacesContext.Provider>
            )}
            <KoalaCollaboration card {...{ navigate, setMobileSidebarOpen }} />
          </>
        }
        listLead={
          <>
            {/* Koala fork, barra dell'owner (22/11/2026): chats shared with the person and not
                opened yet lead the list, above the projects. */}
            {miniSidebar ? null : (
              <KoalaChatPlacesContext.Provider value={koalaChatPlaces}>
                <KoalaSharedChats />
              </KoalaChatPlacesContext.Provider>
            )}
            <KoalaPractices card {...{ navigate, setMobileSidebarOpen }} />
          </>
        }
        isMobile={isMobileSidebar}
        mobileOpen={mobileSidebarOpen}
        setMobileOpen={setMobileSidebarOpen}
        density={botsSidebarDensity}
        collapsed={botsSidebarCollapsed}
        mini={miniSidebar}
        setCollapsedPref={setBotsSidebarCollapsedPref}
        createMenuOpen={createMenuOpen}
        setCreateMenuOpen={setCreateMenuOpen}
        search={search}
        bots={bots}
        groups={groups}
        collapsedSidebarSections={collapsedSidebarSections}
        toggleSidebarSection={toggleSidebarSection}
        setPanel={setPanel}
        navigate={navigate}
        setNewSpaceOpen={dialogs.setNewSpaceOpen}
        setCreateBotOpen={dialogs.setCreateBotOpen}
        chatMenu={chatMenu}
        roster={
          <KoalaChatPlacesContext.Provider value={koalaChatPlaces}>
            {/* Koala fork, chat nella barra: the pinned chats lead the sidebar. */}
            {miniSidebar ? null : <KoalaPinnedChats />}
            <SidebarRoster
              mini={miniSidebar}
              sidebarGroups={sidebarGroups}
              collapsedSidebarSections={collapsedSidebarSections}
              bootstrapMe={bootstrapMe}
              botSections={botSections}
              spaces={spaces}
              rosterDropKey={rosterDrop.rosterDropKey}
              setRosterDropKey={rosterDrop.setRosterDropKey}
              rosterDropAction={rosterDrop.rosterDropAction}
              applyRosterDrop={rosterDrop.applyRosterDrop}
              openSpaceChat={openSpaceChat}
              openSpaceSettings={openSpaceSettings}
              setRenameSectionTarget={dialogs.setRenameSectionTarget}
              setDeleteSectionTarget={dialogs.setDeleteSectionTarget}
              toggleSidebarSection={toggleSidebarSection}
              inGroup={inGroup}
              active={memory ? undefined : active}
              activeGroup={memory ? undefined : activeGroup}
              botsSidebarDensity={botsSidebarDensity}
              dismissedRunErrorIds={composer.dismissedRunErrorIds}
              displayedRunError={composer.displayedRunError}
              draggedBotId={rosterDrop.draggedBotId}
              setDraggedBotId={rosterDrop.setDraggedBotId}
              chatMenu={chatMenu}
              reorderRosterBot={roster.reorderRosterBot}
              activeSnapshot={activeSnapshot}
            />
            {/* Koala fork, team: the teams of agents, below the agents. */}
            <KoalaTeamsSidebar mini={miniSidebar} bots={teamFaceBots} />
          </KoalaChatPlacesContext.Provider>
        }
        archived={
          <KoalaChatPlacesContext.Provider value={koalaChatPlaces}>
            <SnoozedChats
              snoozed={sidebarSpaces.flatMap((space) => [
                ...space.bots
                  .filter((chat) => chatSnoozed(chat, snoozeNow))
                  .map((chat) => ({ kind: "bot" as const, chat })),
                ...space.groups
                  .filter((chat) => chatSnoozed(chat, snoozeNow))
                  .map((chat) => ({ kind: "group" as const, chat })),
              ])}
              showSpaceSearch={search.showSpaceSearch}
              now={snoozeNow}
              snooze={snooze}
              openSpaceChat={openSpaceChat}
            />
            <ArchivedChats
              archivedBots={archivedBots}
              archivedGroups={archivedGroups}
              showSpaceSearch={search.showSpaceSearch}
              rpc={rpc}
              refreshBots={refreshBots}
              setDeleteTarget={dialogs.setDeleteTarget}
              setDeleteGroupTarget={dialogs.setDeleteGroupTarget}
            />
            {/* Koala fork, rifinitura della barra: one «Archivio» for chats and projects. */}
            {miniSidebar ? null : (
              <KoalaArchiveRow
                onOpen={() => {
                  setMobileSidebarOpen(false);
                  navigate(KOALA_PROJECTS_PATH);
                }}
              />
            )}
          </KoalaChatPlacesContext.Provider>
        }
        footerLogos={footerLogos}
        user={session.data?.user}
        boardEnabled={hasLab(bootstrapMe?.labs, "board")}
        navLinks={desktopBridge() ? [] : (bootstrapMe?.navLinks ?? [])}
        openSettings={openSettings}
        openIntegrations={() => setOverlay({ kind: "integrations" })}
        openSkills={() => setOverlay({ kind: "skills" })}
        openAgentImport={() => setOverlay({ kind: "import" })}
        openSpaceChat={openSpaceChat}
      />

      {/* Keep the composer's z-index inside the chat so phone overlays like the side panel cover it. */}
      <KoalaChatViewport
        enabled={!memory}
        data-space-switch="main"
        aria-hidden={mobileSidebarOpen || undefined}
        inert={mobileSidebarOpen || panelCoversChat}
        className="isolate flex min-w-0 flex-1 flex-col bg-background"
      >
        {/* Inside main so the composer and its menus stay above it. */}
        {!mobileSidebarOpen ? (
          <div
            data-sidebar-swipe-edge=""
            data-testid="mobile-sidebar-swipe-edge"
            aria-hidden="true"
            className="absolute bottom-20 start-0 top-16 z-20 w-8 touch-none md:hidden"
          />
        ) : null}
        <CallReturnBar />
        {memoryRoute ? (
          <MemoryPage {...memoryProps} onOpenNavigation={() => setMobileSidebarOpen(true)} />
        ) : null}
        <Away.ShellAwaySummary {...{ navigate, botId, groupId, setMobileSidebarOpen }} />
        <ConsultantCompany {...{ navigate, setMobileSidebarOpen }} />
        <KoalaChatPlacesContext.Provider value={koalaChatPlaces}>
          <KoalaPractices {...{ navigate, setMobileSidebarOpen }} />
        </KoalaChatPlacesContext.Provider>
        <KoalaCollaboration {...{ navigate, setMobileSidebarOpen }} />
        <KoalaNews {...{ navigate, setMobileSidebarOpen }} />
        <KoalaGuide {...{ navigate, setMobileSidebarOpen }} />
        {/* Koala fork, bacheca «Novità»: once after an update, above the chat or the page. */}
        <KoalaNewsTodayCard navigate={navigate} covered={mobileSidebarOpen} />
        {/* The header floats so the transcript scrolls under its buttons. */}
        <div
          ref={chatColumnRef}
          className={memory ? "hidden" : "relative flex min-h-0 flex-1 flex-col"}
        >
          {/* Only the pills take input; the gaps pass clicks and scrolling to the transcript. */}
          <div aria-hidden="true" className="app-drag absolute inset-x-0 top-0 z-10 h-3" />
          {findOpen ? (
            <div className="absolute end-3 top-14 z-20">
              <ChatFindBar
                scope={chatColumnRef}
                inputRef={findInputRef}
                onClose={() => {
                  setFindOpen(false);
                  focusComposer();
                }}
              />
            </div>
          ) : null}
          <ChatHeader
            inGroup={inGroup}
            active={koalaChats.removed ? undefined : active}
            activeGroup={activeGroup}
            activeSnapshot={activeSnapshot}
            koalaBots={bots}
            phoneCallsEnabled={
              Boolean(bootstrapMe?.phoneCallsEnabled) &&
              !koalaChats.chat?.readOnly &&
              !koalaChats.removed
            }
            meetingsEnabled={
              Boolean(bootstrapMe?.meetingsEnabled) &&
              !koalaChats.chat?.readOnly &&
              !koalaChats.removed
            }
            voiceReady={Boolean(voiceStatus?.ready)}
            inCall={Boolean(active) && call?.botId === active?.id}
            panelOpen={chatPanelOpen}
            onOpenNavigation={() => setMobileSidebarOpen(true)}
            onTogglePanel={retainedBot || koalaChats.removed ? () => {} : toggleChatPanel}
            onCall={(bot) => {
              if (call?.botId === bot.id) {
                setCallMinimized(false);
                return;
              }
              callBot(bot);
            }}
          />
          {koalaChats.removed ? (
            <KoalaChatRemoved />
          ) : showNewBotPrompt && !active ? (
            <div className="grid flex-1 place-items-center">
              <KoalaChatsEmptyAgents companyName={koalaChats.list.data?.company.name ?? ""} />
              <KoalaAccessCreationCommand>
                <Button onClick={() => dialogs.setCreateBotOpen(true)}>
                  <Plus size={16} aria-hidden="true" />
                  <Trans>New bot</Trans>
                </Button>
              </KoalaAccessCreationCommand>
            </div>
          ) : (
            <Transcript
              key={activeSnapshot?.threadId}
              meId={userId}
              scrollRef={thread.messageScroll}
              scrollRequest={scrollRequest}
              onScrollRequestHandled={clearScrollRequest}
              {...composer.transcriptProps}
              artifactTarget={transcriptArtifactTarget}
              markedUnreadMessageId={read.markedUnreadMessageId}
              transcript={transcript}
              showToolActivity={showToolActivity}
              olderCursor={activeSnapshot?.olderCursor ?? null}
              unreadAfterSeq={read.unreadAfterSeq}
              loadingOlder={loadingOlder}
              answerableAskIds={answerableAskIds}
              dismissableAskIds={dismissableAskIds}
              running={transcriptRunning}
              workingBots={workingBots}
              workingRoutine={workingRoutineName(workingRuns)}
              koalaJohnnyThreadId={
                bootstrapMe?.koalaJohnnyEnabled === true ? activeSnapshot?.threadId : undefined
              }
              userBubble={userBubble}
              koalaGreeting={
                !inGroup && active ? { bot: active, person: session.data?.user } : undefined
              }
              onCallBack={
                bootstrapMe?.phoneCallsEnabled && !koalaChats.chat?.readOnly && !inGroup && active
                  ? () => callBot(active)
                  : undefined
              }
              onLoadOlder={loadOlder}
              onOpenBot={openBot}
              onAnswer={composer.answerMessage}
              onReply={replyToMessage}
              onMarkUnread={markMessageUnread}
              onQuote={quoteMessage}
              onQuoteShortcutChange={registerQuoteShortcut}
              onReact={composer.reactToMessage}
              onJumpToMessage={jumpToReplyMessage}
              onOpenPeerMessages={openPeerMessages}
              memberName={resolveTranscriptMemberName}
              peerBot={resolveTranscriptBot}
              onRefresh={refreshActiveThread}
              onBotChanged={refreshBots}
              onAddRoutine={addSkillRoutine}
              voiceReady={Boolean(voiceStatus?.ready)}
              speakingMessageId={speakingMessageId}
              callHoldsSpeaker={callHoldsSpeaker}
              onSpeak={speakMessage}
              onOpenComputer={computerControls.onOpenComputer}
              onReleaseComputer={computerControls.onReleaseComputer}
              onOpenImportSetup={openImportSetup}
              onOpenAgentImport={openAgentImport}
              rpc={rpc}
            />
          )}
        </div>
        {!koalaChats.removed && (active || activeGroup) ? (
          // Let messages continue behind the composer's rounded top corners.
          <div
            data-koala-chat-composer
            className={memory ? "hidden" : "pointer-events-none relative z-30 -mt-7"}
          >
            {recordingSkill ? (
              <div className="pointer-events-auto bg-background px-6 pb-2 text-center text-body-sm text-destructive">
                <Trans>Teaching in progress. Stop teaching before sending a new message.</Trans>
              </div>
            ) : null}
            {/* Koala fork (22/11/2026): one small capsule says that Johnny reads the chat, follows
                it, or both; a tap opens the full explanations. */}
            {/* In a group the notice follows the group's own thread: Johnny may follow it too. */}
            <KoalaJohnnyChatNotice
              threadId={inGroup ? activeGroup?.threadId : koalaChats.chat?.threadId}
            />
            {!inGroup ? <KoalaChatWritingNotice /> : null}
            <Composer
              key={inGroup ? `group:${groupId}` : `chat:${chatThreadId ?? active?.id}`}
              draftKey={inGroup ? `group:${groupId}` : `chat:${chatThreadId ?? active?.id}`}
              enterToSend={enterToSend}
              sendColors={userBubble}
              modelPicker={
                chatPreferences.composerModelPicker ? (
                  <ComposerModelPicker
                    target={transcriptArtifactTarget}
                    activeName={inGroup ? activeGroup?.name : active?.name}
                    onOpenSettings={() => openSettings("models")}
                  />
                ) : undefined
              }
              // Koala fork, Officina (23/11/2026): in a table the field says «Scrivi a Mario e Johnny».
              activeName={
                inGroup
                  ? (activeGroup?.name ?? activeSnapshot?.groupName)
                  : koalaChats.chat?.table && active
                    ? koalaTableWith(active.name)
                    : active?.name
              }
              running={composerRunning}
              disabled={Boolean(recordingSkill)}
              pendingAttachments={composer.activePendingAttachments}
              attachmentNotice={composer.attachmentNotice}
              sendError={sendError}
              imageConfirmation={composer.imageConfirmation}
              onDraftEdited={composer.clearImageConfirmation}
              onOpenModels={() => {
                // A group's failed run belongs to one member; change that bot's model.
                const failedBotId =
                  inGroup && composer.displayedRunError ? activeSnapshot?.run?.botId : null;
                if (active && !inGroup) {
                  setPanel("settings");
                  setModelFocusRequest(Date.now());
                } else if (failedBotId) {
                  openChatSettings("bot", failedBotId);
                  setModelFocusRequest(Date.now());
                } else openSettings("models");
              }}
              onOpenConnections={() => openSettings("models")}
              onOpenBilling={() => openSettings("billing")}
              runError={composer.displayedRunError}
              runErrorId={composer.displayedRunErrorId}
              onRunErrorPresented={composer.handleRunErrorPresented}
              onDismissError={composer.dismissComposerError}
              sending={sending}
              fileInputRef={composer.fileInputRef}
              onAttachmentPick={composer.onAttachmentPick}
              onRemoveAttachment={composer.removeAttachment}
              onAttachmentLevelChange={composer.setAttachmentLevel}
              onSend={composer.sendMessage}
              onStop={stopRun}
              phoneCallsEnabled={bootstrapMe?.phoneCallsEnabled === true}
              dictationTranscribe={
                voiceStatus
                  ? Boolean(voiceStatus.dictationTranscribe ?? voiceStatus.transcribe)
                  : undefined
              }
              dictationServerOnly={voiceStatus?.dictationTranscribe === true}
              artifactTarget={transcriptArtifactTarget}
              replyTarget={composer.replyTarget}
              replyQuotes={composer.replyQuotes}
              quoteActions={{
                authorOf: replyAuthor,
                remove: composer.removeQuote,
                comment: composer.setQuoteComment,
              }}
              replyTargetName={replyTargetName}
              onClearReply={composer.clearReply}
              mentionTargets={composerMentionTargets}
              onMentionOpen={composerMentions.onMentionOpen}
              agentSkills={agentSkills}
              onSlashOpen={refreshAgentSkills}
              onSlashAction={(action) => {
                if (action === "chat-settings") {
                  setPanel(inGroup ? "group-settings" : "settings");
                  return;
                }
                if (action === "settings-general") {
                  openSettings("general");
                  return;
                }
                if (action === "settings-usage") {
                  openSettings("usage");
                }
              }}
            />
          </div>
        ) : null}
      </KoalaChatViewport>

      <PageViewHost />
      <CallCard onSettings={() => openSettings("voice")} />
      <IncomingCall
        bots={bootstrapMe?.phoneCallsEnabled ? bots : []}
        transcribe={voiceStatus ? Boolean(voiceStatus.transcribe) : undefined}
        onAnswered={(botId) => navigate(`/app/${botId}`)}
      />

      <ShellSidePanel
        rpc={rpc}
        panel={memory || koalaChats.removed ? null : panel}
        setPanel={setPanel}
        active={active}
        activeGroup={activeGroup}
        bots={bots}
        groups={groups}
        setBots={setBots}
        setGroups={setGroups}
        navigate={navigate}
        refreshBots={refreshBots}
        refreshGroupThread={refreshGroupThread}
        discardChatAttachments={composer.discardThreadAttachments}
        onCoversChat={setPanelCoversChat}
        onOverlays={setPanelOverlays}
        computerOpen={!memory && !koalaChats.removed && computerOpen}
        computerPanel={
          active ? (
            <ComputerPanel
              bot={active}
              computer={computer}
              computerOpen={computerOpen}
              embeddedScreenUrl={panel === "settings" ? computerControls.embeddedScreenUrl : null}
              screenFrameKey={computerState.screenFrameKey}
              heldScreen={computerState.heldScreen}
              screenFrameRef={computerState.setScreenFrame}
              computerScreenError={computerControls.computerScreenError}
              computerBooting={computerControls.computerBooting}
              booting={booting}
              showingRecoveryHint={computerControls.showingRecoveryHint}
              showComputerRecoveryHint={computerControls.showComputerRecoveryHint}
              sandboxProvider={bootstrapMe?.sandboxProvider}
              onRecovered={(sandboxProvider) => {
                setBootstrapMe((prev) => (prev ? { ...prev, sandboxProvider } : prev));
                computerControls.holdComputerRecovery();
              }}
              onRecoveryDismissed={computerControls.releaseComputerRecovery}
              onOpenComputerSettings={
                bootstrapMe?.computerSettingsEnabled === true
                  ? () => openSettings("computer")
                  : undefined
              }
              onOpen={() => void openComputer()}
              cleaningUpDisk={cleaningUpDisk}
              onCleanUpDisk={() => {
                const botId = active.id;
                setCleaningUpDisk(true);
                void rpc.threads
                  .send({
                    botId,
                    clientNonce: newClientId(),
                    text: t`Your computer's disk is nearly full. Free up space by removing build output and caches you no longer need.`,
                  })
                  .then(async () => {
                    // The refresh must read the dismissal, or it would paint the warning again.
                    await dismissDiskWarning(botId);
                    void refreshThread(botId);
                  })
                  .catch((error: unknown) => composer.setSendError(errorText(error)))
                  .finally(() => setCleaningUpDisk(false));
              }}
              onDismissDiskWarning={() => void dismissDiskWarning(active.id)}
            />
          ) : null
        }
        routineList={{
          routines: activeRoutines,
          loaded: routinesLoaded,
          runningRoutineId:
            snapshot?.run && isActive(snapshot.run.status)
              ? (snapshot.run.routineId ?? undefined)
              : undefined,
          onCreate: () => startRoutine(),
          onEdit: startRoutine,
          onStop: () => void stopRun(),
          onToggle: (routine, on) => {
            // A one-shot that never ran needs a run time, which only its editor can take.
            if (on && routineNeedsOneShotArm(routine, routine.crons)) {
              startRoutine(routine);
              return;
            }
            thread.setRoutines((current) =>
              current.map((item) => (item.id === routine.id ? { ...item, active: on } : item)),
            );
            // One update per routine at a time, so quick presses cannot race; the last one wins.
            const queued = routineToggles.current.get(routine.id);
            routineToggles.current.set(routine.id, on);
            if (queued !== undefined) return;
            void (async () => {
              let sent: boolean | undefined;
              try {
                while (routineToggles.current.get(routine.id) !== sent) {
                  sent = routineToggles.current.get(routine.id);
                  await rpc.routines.update({ routineId: routine.id, active: sent });
                }
              } catch (error) {
                composer.setSendError(errorText(error));
              } finally {
                routineToggles.current.delete(routine.id);
                // Another bot opened since must not have its own refresh superseded.
                if (activeBotId.current === routine.botId)
                  void refreshThread(routine.botId).catch(() => undefined);
              }
            })();
          },
        }}
        routineEditorProps={routineEditorProps}
        openBot={openBot}
        modelFocusRequest={modelFocusRequest}
        onClearBot={(bot) => dialogs.setClearTarget({ kind: "bot", chat: bot })}
      />

      <Suspense fallback={null}>
        <ShellDialogs
          dialogs={dialogs}
          rpc={rpc}
          bots={bots}
          activeId={active?.id}
          activeGroupId={activeGroup?.id}
          alive={alive}
          navigate={navigate}
          setPanel={setPanel}
          refreshBots={refreshBots}
          closeMobileSidebar={() => setMobileSidebarOpen(false)}
          createBot={createBot}
          botAvatarSet={bootstrapMe?.botAvatarSet ?? DEFAULT_NEW_BOT_AVATAR_SET}
          discardChatAttachments={composer.discardThreadAttachments}
          clearOpenThread={() => {
            thread.resetHistory();
            thread.updateSnapshot((current) =>
              current ? { ...current, messages: [], olderCursor: null, run: null } : current,
            );
          }}
          deleteRoutineDialogProps={deleteRoutineDialogProps}
          paletteActions={paletteActions}
        />
        <AppOverlays
          overlay={overlay}
          setOverlay={setOverlay}
          activeBotId={activeBotId.current}
          stdioEnabled={bootstrapMe?.mcpStdioEnabled === true}
          messagingEnabled={messagingSurfaceEnabled}
          onConnectedAppsChange={setFooterLogos}
          onOpenBot={(bot) => {
            openCreatedBot(bot);
            // As after any new bot: the Space's sections and counts come from the server.
            void refreshBots().catch(() => undefined);
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SettingsOverlays
          rpc={rpc}
          queries={queries}
          overlay={overlay}
          setOverlay={setOverlay}
          settingsSpace={settingsSpace}
          showSettings={settingsSpaceId === null || Boolean(settingsSpace)}
          spaces={spaces}
          renameSpace={renameSpace}
          removeSpace={removeSpace}
          leftSpace={leftSpace}
          refreshSpaces={() => refreshBots()}
          alive={alive}
          user={session.data?.user}
          refetchSession={() => session.refetch({ query: { disableCookieCache: true } })}
          bootstrapMe={bootstrapMe}
          setBootstrapMe={setBootstrapMe}
          messagingEnabled={messagingSurfaceEnabled}
          peerConversation={peerConversation}
          setPeerConversation={setPeerConversation}
          active={active}
          peerBot={resolveTranscriptBot}
          openNewSpace={() => dialogs.setNewSpaceOpen(true)}
          onOpenBot={(bot) => {
            openCreatedBot(bot);
            void bestEffort("refresh bots after opening one", refreshBots());
          }}
        />
      </Suspense>

      <KeyboardShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        host={{ desktop: Boolean(desktopBridge()), apple: isApplePlatform() }}
        dictation={
          Boolean(bootstrapMe?.phoneCallsEnabled) || voiceStatus?.dictationTranscribe === true
        }
        modelPicker={chatPreferences.composerModelPicker}
      />

      {computerOpen && computerBot ? (
        <ComputerOverlay
          bot={computerBot}
          computer={computer}
          computerViewport={computerState.computerViewport}
          recordingSkill={recordingSkill}
          teachBusy={teachBusy}
          hasControl={computerControls.hasControl}
          composerRunning={composerRunning}
          sending={sending}
          booting={booting}
          sendError={sendError}
          embeddedScreenUrl={computerControls.embeddedScreenUrl}
          screenFrameKey={computerState.screenFrameKey}
          heldScreen={computerState.heldScreen}
          screenFrameRef={computerState.setScreenFrame}
          computerScreenError={computerControls.computerScreenError}
          computerBooting={computerControls.computerBooting}
          onStopTeaching={stopTeaching}
          onStopRun={() => void stopRun()}
          onRelease={computerControls.releaseComputer}
          onTakeControl={() => void openComputer(computerBot.id, true)}
          onStart={() => void openComputer(computerBot.id)}
          onRefreshTeaching={refreshActiveTeaching}
          onClose={() => setComputerOpen(false)}
        />
      ) : null}
    </BotsSidebarLayout>
  );

  // Render nothing until the first bot list lands so the chat chrome does not flash a bot-less state.
  return (
    <SpaceRpcProvider spaceId={shellSpaceId}>
      <KoalaChatsContext.Provider value={koalaChats}>
        <KoalaChatsDialogs />
        {initialBotsLoaded ? (
          <>
            <KoalaAccessNotices />
            <KoalaGuestAppointmentNotices />
            <KoalaPracticeModelNotice />
            {bootstrapMe?.koalaMemoryWriterAvailable && <KoalaWriterModelNotice />}
          </>
        ) : null}
        {initialBotsLoaded || initialLoadFailed ? (
          <PersonCallsProvider value={personCalls}>
            <InboundOriginProvider value={bootstrapMe?.inboundOrigin}>
              <PagesProvider value={pages}>
                <KoalaCheckProvider value={koalaChecks}>
                  <KoalaRosterProvider value={bots}>{shell}</KoalaRosterProvider>
                </KoalaCheckProvider>
              </PagesProvider>
            </InboundOriginProvider>
          </PersonCallsProvider>
        ) : (
          <PageLoading />
        )}
      </KoalaChatsContext.Provider>
    </SpaceRpcProvider>
  );
}
