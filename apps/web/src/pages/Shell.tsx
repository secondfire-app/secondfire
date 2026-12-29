import type { Bot } from "@secondfire/contracts";
import { shownBotThreadId } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { useIsMobile } from "@secondfire/ui-web/hooks/use-mobile";
// SECONDFIRE: guests
import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CallCard } from "../components/call/CallCard";
import { LazyIncomingCall } from "../components/call/LazyIncomingCall";
import { ComputerUpdateProgress } from "../components/computers/ComputerUpdateProgress";
import { PageLoading } from "../components/PageLoading";
import { PageViewHost } from "../components/pages/PageViewHost";
import { authClient } from "../lib/auth/auth";
import { toolActivityPreference } from "../lib/chat/tool-activity-preference";
import { composerEnterToSendPreference } from "../lib/composer/composer-enter-to-send-pref";
import { PagesProvider, usePagesForChat } from "../lib/pages/pages";
import { desktopBridge } from "../lib/platform/desktop";
import { useDesktopMacApps } from "../lib/platform/desktop-mac-apps";
import { usePreloadRecoveryState } from "../lib/platform/preload-recovery";
import { botsSidebarDensityPreference } from "../lib/preferences/bots-sidebar-density-pref";
// SECONDFIRE: guests
import { queryClient, spaceQueries } from "../lib/query/query";
import type { RpcClient } from "../lib/query/rpc";
import { createSpaceRpc, rpcForSpace, selectedSpaceId } from "../lib/query/rpc";
import { SpaceRpcProvider } from "../lib/query/space-rpc";
import { InboundOriginProvider } from "../lib/routines/inbound-url";
import { useRequestedBotPanel } from "../secondfire-look/bot-panel"; // SECONDFIRE: look
import { useRailSpaceSwitch } from "./shell/app-rail";
import type { CreateBotDialogInput } from "./shell/bots/create-bot-dialog";
import { createBotInSpace } from "./shell/bots/create-bot-in-space";
import { NewBotPrompt } from "./shell/bots/new-bot-prompt";
import { useTeaching } from "./shell/bots/use-teaching";
import { ChatColumn } from "./shell/chat/chat-column";
import { useChatMenu } from "./shell/chat/chat-context-menu";
import { ChatHeader } from "./shell/chat/chat-header";
import { HelperDetailsContext, useHelperDetails } from "./shell/chat/helper-details";
import { OpenChatContent } from "./shell/chat/secondfire-chat-level"; // SECONDFIRE: data-levels
import { SecondfireWorkStatus } from "./shell/chat/secondfire-work-status"; // SECONDFIRE: work-continuity
import { Transcript } from "./shell/chat/transcript";
import { useChatRead } from "./shell/chat/use-chat-read";
import { useMessageActions } from "./shell/chat/use-message-actions";
import { useMessageJump } from "./shell/chat/use-message-jump";
import { useReadAloud } from "./shell/chat/use-read-aloud";
import { useThreadState } from "./shell/chat/use-thread-state";
import { useThreadSync } from "./shell/chat/use-thread-sync";
import { useTranscriptView } from "./shell/chat/use-transcript-view";
import { ChatComposerArea } from "./shell/composer/chat-composer-area";
import { useComposerActions } from "./shell/composer/use-composer-actions";
import { useComposerMentions } from "./shell/composer/use-composer-mentions";
import { useComposerModelShortcuts } from "./shell/composer/use-composer-model-shortcuts";
import { ComputerPanel } from "./shell/computers/computer-panel";
import { usePilotHistories } from "./shell/computers/secondfire-pilot-history"; // SECONDFIRE: freefall-engine
import { answerWebComputerProposal } from "./shell/computers/secondfire-proposal-panel"; // SECONDFIRE: command-lab
import { useComputerControls, useComputerState } from "./shell/computers/use-computer";
import { useComputerChat, usePanelBehindComputer } from "./shell/computers/use-computer-chat";
import { HostComputerPrompt } from "./shell/host-computer-prompt";
import { usePointAsk } from "./shell/point-ask/use-point-ask";
import { KeyboardShortcuts, ShellDialogs, useShellDialogs } from "./shell/shell-dialogs";
import { AppOverlays, ComputerOverlay, SettingsOverlays } from "./shell/shell-overlays";
import { isApplePlatform } from "./shell/shell-shortcuts";
import { useSideChats } from "./shell/side-chat/use-side-chats";
import { ShellSidePanel } from "./shell/side-panel";
import { ArchivedChats } from "./shell/sidebar/archived-chats";
import { useInboxScope, useWebInboxFilter } from "./shell/sidebar/inbox-organization-scope"; // SECONDFIRE: space-inbox-scope
import { ShellSidebar } from "./shell/sidebar/shell-sidebar";
import { BotsSidebarLayout } from "./shell/sidebar/sidebar-layout";
import { SidebarRoster } from "./shell/sidebar/sidebar-roster";
import { SnoozedChats } from "./shell/sidebar/snoozed-chats";
import { useChatSnooze } from "./shell/sidebar/use-chat-snooze";
import { useMobileSidebar } from "./shell/sidebar/use-mobile-sidebar";
import { useSidebarExpansion } from "./shell/sidebar/use-sidebar-expansion";
import { useInboxNavigation } from "./shell/sidebar/use-sidebar-scroll";
import { useSidebarSearch } from "./shell/sidebar/use-sidebar-search";
import { useSidebarView } from "./shell/sidebar/use-sidebar-view";
import { useSnoozeClock } from "./shell/sidebar/use-snooze-clock";
import {
  useRosterDrop,
  useSpaceBootstrap,
  useSpaceRoster,
  useSpaceRosterSeed,
} from "./shell/sidebar/use-space-roster";
import { useSpaceEpoch } from "./shell/space-switch";
import { TimezonePrompt, withSavedTimezone } from "./shell/timezone-prompt";
import { useActiveChat } from "./shell/use-active-chat";
import { useBotCall } from "./shell/use-bot-call";
import { useBrowserNotifications } from "./shell/use-browser-notifications";
import { usePaletteActions } from "./shell/use-palette-actions";
import { useReportedUiLocale } from "./shell/use-reported-ui-locale";
import { chatSettingsOpener, useRightPanel, useRightPanelRestore } from "./shell/use-right-panel";
import { useRoutineEditor } from "./shell/use-routine-editor";
import { useRoutineList } from "./shell/use-routine-list";
import { useShellAccount } from "./shell/use-shell-account-secondfire"; // SECONDFIRE: guests
import { chatAlertRoute, useShellNavigation } from "./shell/use-shell-navigation";
import { useShellReadyMarks } from "./shell/use-shell-ready-marks";
import { useShellSettings } from "./shell/use-shell-settings";
import { useShellShortcutActions } from "./shell/use-shell-shortcut-actions";
import { useShellStatus } from "./shell/use-shell-status";
import { useSpaceActions } from "./shell/use-space-actions";
import { useOpenSpaceChat } from "./shell/use-space-switch";

export function ShellPage() {
  const spaceEpoch = useSpaceEpoch();
  const inbox = useInboxNavigation();
  const orgScope = useInboxScope(); // SECONDFIRE: space-inbox-scope
  return <SpaceShell key={spaceEpoch} inbox={inbox} orgScope={orgScope} />; // SECONDFIRE: space-inbox-scope
}

function SpaceShell({
  inbox,
  orgScope, // SECONDFIRE: space-inbox-scope
}: {
  inbox: ReturnType<typeof useInboxNavigation>;
  orgScope: ReturnType<typeof useInboxScope>; // SECONDFIRE: space-inbox-scope
}) {
  const { botId, groupId } = useParams();
  const [shellSpaceId] = useState(selectedSpaceId);
  const [landingRpc] = useState(() => createSpaceRpc(shellSpaceId));
  const session = authClient.useSession();
  const userId = session.data?.user.id;
  // Held from the first render, so Cmd/Ctrl+N works before the sidebar has data.
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const { seed, startChat } = useSpaceRosterSeed(userId ?? null, shellSpaceId, botId, groupId);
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
  const roster = useSpaceRoster({ rpc: landingRpc, seed, navigate, redirectKeepingOverlay });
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
  // Resuming a paused default must not redirect actions away from the visible chat.
  const openSpaceId = shellSpaceId ?? bootstrapMe?.spaceId ?? null;
  const rpc = openSpaceId ? rpcForSpace(openSpaceId) : landingRpc;
  const queries = spaceQueries(userId ?? null, openSpaceId);
  const otherChats = spaces.flatMap((space) => [...space.bots, ...space.groups]);
  const snoozeNow = useSnoozeClock([...bots, ...groups, ...otherChats]);
  const snooze = useChatSnooze({
    rpc,
    openSpaceId: bootstrapMe?.spaceId,
    setBots,
    setGroups,
    setSpaces,
    refreshBots,
  });
  const { collapsedSidebarSections, toggleSidebarSection } = useSidebarExpansion(userId);
  // SECONDFIRE: web-alias-access
  const { me, chatPreferences, canCreateSkills, webAliasRestricted } = useShellAccount(
    queries,
    userId,
    bootstrapMe,
  ); // SECONDFIRE: guests
  const enterToSend = composerEnterToSendPreference.use();
  const showToolActivity = toolActivityPreference.use();
  const thread = useThreadState(chatPreferences.streamReplies);
  const { snapshot } = thread;
  const botsSidebarDensity = botsSidebarDensityPreference.use();
  const rightPanel = useRightPanel({ searchParams, setSearchParams });
  const { panel, modelFocusRequest, setModelFocusRequest } = rightPanel;
  const [peerConversation, setPeerConversation] = usePreloadRecoveryState<{
    peerBotId: string;
    peerBotName: string;
  } | null>("peerConversation", null);
  const {
    agentSkills,
    refreshAgentSkills,
    messagingEnabled: messagingSurfaceEnabled,
    messagingProviders,
    messagingIdentities,
    chatConnections,
    voiceStatus,
  } = useShellStatus(queries, Boolean(session.data?.user), webAliasRestricted); // SECONDFIRE: web-alias-access
  const { mobileSidebarOpen, setMobileSidebarOpen, swipeHandlers } = useMobileSidebar();
  const search = useSidebarSearch({ rpc, navigate, setMobileSidebarOpen });
  const isMobileSidebar = useIsMobile();
  const pages = usePagesForChat();
  const openSpaceChatRef = useRef<(spaceId: string, path: string) => void>(() => {});
  // SECONDFIRE: space-inbox-scope
  const scoped = useWebInboxFilter(spaces, openSpaceId, orgScope, userId, openSpaceChatRef);
  const sidebar = useSidebarView({
    filter: scoped.filter, // SECONDFIRE: space-inbox-scope
    roster,
    setFilter: scoped.setFilter, // SECONDFIRE: space-inbox-scope
    userId,
    isMobile: isMobileSidebar,
    bootstrapMe,
    spaces,
    bots,
    groups,
    botSections,
    searchQuery: search.query,
    now: snoozeNow,
    openSpaceChat: openSpaceChatRef,
  });
  const { inGroup, routeChat, active, activeGroup, activeBotId, activeGroupId, userBubble } =
    useActiveChat({ botId, groupId, startChat, bots, groups, now: snoozeNow, openSpaceId });
  const { call, onCallBack, voiceCall, voice } = useBotCall({
    bot: inGroup ? undefined : active,
    phoneCallsEnabled: Boolean(bootstrapMe?.phoneCallsEnabled),
    voiceStatus,
    openVoiceSettings: () => openSettings("voice"),
    spaceId: openSpaceId,
  });
  const selectBot = useCallback(
    (id: string) => {
      setMobileSidebarOpen(false);
      navigate(`/app/${id}`);
    },
    [navigate, setMobileSidebarOpen],
  );
  const computerState = useComputerState({ rpc, panel, activeId: active?.id, activeBotId });
  const { computerOpen, setComputerOpen, commitComputer } = computerState;
  const { topPanel, setPanel } = usePanelBehindComputer(rightPanel, computerState);
  useReportedUiLocale(rpc, bootstrapMe?.locale);
  const dialogs = useShellDialogs();
  const rosterSignals = useSpaceBootstrap({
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
      rpc: landingRpc,
      activeBotId,
      activeGroupId,
      notificationSounds: me?.chatPreferences?.notificationSounds,
      openChat: (chat) => {
        setMobileSidebarOpen(false);
        if (chat.spaceId && chat.spaceId !== shellSpaceId)
          openSpaceChatRef.current(chat.spaceId, chatAlertRoute(chat));
        else navigate(chatAlertRoute(chat));
      },
      meId: userId,
      groupsRef,
      roster: rosterSignals,
    },
  );
  useDesktopMacApps(rpc, shellSpaceId, inGroup ? undefined : active?.id);
  const live = voiceStatus?.ready && voiceStatus.realtime && !voiceStatus.realtimeOnly;
  const pointAsk = usePointAsk({
    bots,
    activeBotId: active?.id,
    navigate,
    me: bootstrapMe,
    live,
    liveChatRequired: voiceStatus?.liveChatRequired, // SECONDFIRE: local-voice
  });
  const view = useTranscriptView({
    snapshot,
    inGroup,
    groupId,
    active,
    activeGroup,
    bots,
    archivedBots,
    meId: userId,
  });
  const read = useChatRead({
    snapshot: searchParams.get("m") ? null : snapshot,
    rpc,
    active,
    groupId,
    activeGroup,
    setBots,
    setGroups,
    snoozeNow,
    hidden: !!view.back || (pointAsk !== null && pointAsk.state.phase !== "panel"),
  });
  const {
    refreshThread,
    refreshGroupThread,
    refreshThreadRef,
    refreshGroupThreadRef,
    refreshActiveThread,
    paging,
    terminalRunReceipts,
  } = useThreadSync({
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
  });
  const {
    editorProps: routineEditorProps,
    deleteDialogProps: deleteRoutineDialogProps,
    editingRoutine,
    restoreRoutine,
    editRoutine,
    startRoutine,
    runFromList,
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
    onConnectApps: () => setOverlay({ kind: "integrations" }),
    messagingIdentities,
    chatConnections,
    messagingProviders,
  });
  // Until this visit's read lands, a bot shows the skills it had last time.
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
  const {
    chatPanelOpen,
    toggleChatPanel,
    focusComposer,
    registerQuoteShortcut,
    shortcutsOpen,
    setShortcutsOpen,
    findOpen,
    closeFind,
    findInputRef,
  } = useShellShortcutActions({
    botId,
    groupId,
    active,
    activeGroup,
    bots,
    botSections,
    snoozeNow,
    navigate,
    selectBot,
    setCommandPaletteOpen: dialogs.setCommandPaletteOpen,
    setCreateMenuOpen,
    setOverlay,
    panel: topPanel,
    setPanel,
    panelOverlays: rightPanel.panelOverlays,
    computerOpen,
    isMobileSidebar,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    sidebarCollapsed: sidebar.collapsed,
    setSidebarCollapsed: sidebar.setCollapsedPref,
    openSidebarSearch: () => search.setSearchOpen(true),
    modelShortcuts,
    refreshThread,
  });
  const {
    settingsSpaceId,
    settingsSpace,
    openSettings,
    openSpaceSettings,
    openApprovalSettings,
    openImportSetup,
    openAgentImport,
  } = useShellSettings({
    approvalOverrides: () => queryClient.fetchQuery(queries.spaceSettings.overrides.queryOptions()),
    overlay,
    setOverlay,
    searchParams,
    setSearchParams,
    spaces,
    currentSpaceId: selectedSpaceId() ?? bootstrapMe?.spaceId ?? null,
    rosterRefreshed: roster.rosterRefreshed,
    refreshActiveThread,
  });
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
  const { activeSnapshot, transcript, composerRunning } = view;
  const sideChats = useSideChats(rpc, userId, view, setPanel);
  // SECONDFIRE: freefall-engine
  const underMessages = usePilotHistories(view.artifactTarget, activeSnapshot, sideChats.receipts);
  const { composerMentionTargets, footerLogos, setFooterLogos } = useComposerMentions({
    activeBot: active ?? undefined,
    spaceId: openSpaceId,
    userId,
    rpc,
    queries,
    bots,
    groups,
    groupId,
    integrationsOpen: overlay?.kind === "integrations",
    initialBotsLoaded,
    connectionsEnabled: !webAliasRestricted, // SECONDFIRE: web-alias-access
  });
  // Hide the prompt while navigating to onboarding or reopening a group chat.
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

  useShellReadyMarks({
    botsLoaded: initialBotsLoaded,
    active,
    snapshotBotId: snapshot?.botId,
    ready: shellReady,
  });
  const { scrollRequest, clearScrollRequest, jumpToReplyMessage } = useMessageJump({
    exitChain: view.back,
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
  const helper = useHelperDetails(activeSnapshot?.messages, topPanel, setPanel, jumpToReplyMessage);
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
  const { computerBot } = computerControls;
  const chatFits = !isMobileSidebar && !recordingSkill;
  const computerChat = useComputerChat(computerOpen ? computerBot : undefined, active, chatFits);
  const composerOptions = {
    chainReplyId: view.chainReplyId,
    rpc,
    queries,
    spaceId: openSpaceId,
    pageSession: pages.session,
    activeId: active?.id,
    inGroup,
    groupId,
    activeBotId,
    activeGroupId,
    botsRef,
    bootstrapMe,
    pointAsk,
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
  };
  const composer = useComposerActions(composerOptions);
  const { stopping, sendError, stopRun } = composer;
  // SECONDFIRE: local-voice
  const { speakingMessageId, speakMessage, callHoldsSpeaker, browserVoiceReady } = useReadAloud({
    active,
    snapshot,
    callBotId: call?.botId,
    activeBotId,
    sentRunIds: composer.sentRunIds,
    pendingSendBotId: composer.pendingSendBotId,
    openVoiceSettings: () => openSettings("voice"),
    // SECONDFIRE: local-voice
    serverVoiceReady: voiceStatus?.ready,
    loadVoiceThread: groupId
      ? () => rpc.threads.get({ groupId })
      : active
        ? () => rpc.threads.get({ botId: active.id })
        : undefined,
  });
  const routineList = useRoutineList({
    rpc,
    queries,
    thread,
    active,
    inGroup,
    activeBotId,
    refreshThread,
    startRoutine,
    runFromList,
    stopRun,
    setSendError: composer.setSendError,
  });
  const openChatSettings = chatSettingsOpener(
    rightPanel,
    userId,
    bootstrapMe?.spaceId,
    openSpaceChat,
    navigate,
  );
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
  // SECONDFIRE: look
  useRequestedBotPanel(inGroup ? undefined : active?.id, rightPanel, searchParams, setSearchParams);
  const rosterDrop = useRosterDrop({
    rpc,
    bots,
    spaces,
    openSpaceId: bootstrapMe?.spaceId,
    reorderRosterBot: roster.reorderRosterBot,
    refreshBots,
    refreshGroupThread: (id) => refreshGroupThreadRef.current(id),
    activeGroupId,
    setSendError: composer.setSendError,
  });
  const openBot = useCallback((id: string) => navigate(`/app/${id}`), [navigate]);
  const { replyToMessage, quoteMessage, markMessageUnread } = useMessageActions({
    activeId: active?.id,
    groupId,
    replyToMessage: composer.replyToMessage,
    addQuote: composer.addQuote,
    focusComposer,
    quoteBlocked: computerChat.covered || mobileSidebarOpen || Boolean(isMobileSidebar && panel),
    markBotUnread: read.markBotUnread,
    markGroupUnreadFrom: read.markGroupUnreadFrom,
  });
  const { teachBusy, stopTeaching, refreshActiveTeaching } = useTeaching({
    activeId: active?.id,
    rpc,
    queries,
    thread,
    activeBotId,
    refreshThreadRef,
    closeComputer: () => setComputerOpen(false),
  });
  const paletteActions = usePaletteActions({
    me: bootstrapMe,
    canCreateSkills, // SECONDFIRE: guests
    messagingEnabled: messagingSurfaceEnabled,
    onNewBot: () => dialogs.setCreateBotOpen(true),
    onNewGroup: () => setPanel("create-group"),
    onNewSection: () => dialogs.setNewSectionTarget({ kind: "empty" }),
    onNewSpace: () => dialogs.setNewSpaceOpen(true),
    onShortcuts: () => setShortcutsOpen(true),
    setOverlay,
    openSettings,
  });
  const { renameSpace, removeSpace, leftSpace } = useSpaceActions({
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
  function openAndRefreshBot(bot: Bot) {
    openCreatedBot(bot);
    void bestEffort("refresh bots after opening one", refreshBots());
  }
  const createBot = (input: CreateBotDialogInput, client: RpcClient) =>
    createBotInSpace(input, client, {
      navigationRevision,
      openSpaceChat,
      openCreatedBot,
      refreshBots,
      startFocusPrompt: composer.startFocusPrompt,
      closeDialog: () => dialogs.setCreateBotOpen(false),
    });
  const chatMenu = useChatMenu({
    bots,
    groups,
    spaces,
    rpc,
    sections: botSections,
    spaceId: bootstrapMe?.spaceId,
    setSpaces,
    refreshBots,
    read,
    snooze,
    dialogs,
    openChatSettings,
    openSpaceChat,
  });
  if (!initialBotsLoaded && !initialLoadFailed) return <PageLoading />;
  const composerProps: React.ComponentProps<typeof ChatComposerArea> = {
    startSideChat: sideChats.start,
    composer,
    inGroup,
    groupId,
    active,
    activeGroup,
    activeSnapshot,
    meId: userId,
    memberName: view.resolveMemberName,
    recordingSkill: Boolean(recordingSkill),
    running: composerRunning,
    enterToSend,
    sendColors: userBubble,
    modelPicker: chatPreferences.composerModelPicker ? modelShortcuts.pickerProps : null,
    onBotSaved: (updated) =>
      setBots((current) => current.map((bot) => (bot.id === updated.id ? updated : bot))),
    space: bootstrapMe, // SECONDFIRE: johnny
    phoneCallsEnabled: bootstrapMe?.phoneCallsEnabled === true,
    voiceCall,
    dictationTranscribe: voiceStatus ? Boolean(voiceStatus.transcribe) : undefined,
    artifactTarget: view.artifactTarget,
    mentionTargets: composerMentionTargets,
    agentSkills,
    onSlashOpen: refreshAgentSkills,
    openSettings,
    openChatSettings,
    setPanel,
    onDismissPanel: () => rightPanel.dismissPanel(computerOpen, Boolean(helper.panel)),
    setModelFocusRequest,
  };
  const transcriptProps: React.ComponentProps<typeof Transcript> = {
    sideChats: underMessages, // SECONDFIRE: freefall-engine
    scrollRef: thread.messageScroll,
    besideComputer: computerChat.beside,
    scrollRequest,
    onScrollRequestHandled: clearScrollRequest,
    ...view.transcriptProps,
    ...composer.transcriptProps,
    markedUnreadMessageId: read.markedUnreadMessageId,
    showToolActivity,
    unreadAfterSeq: read.unreadAfterSeq,
    ...paging,
    ...view.chainPaging,
    userBubble,
    onCallBack,
    onOpenBot: openBot,
    onReply: replyToMessage,
    onMarkUnread: markMessageUnread,
    onQuote: quoteMessage,
    onQuoteShortcutChange: registerQuoteShortcut,
    onJumpToMessage: jumpToReplyMessage,
    onOpenPeerMessages: setPeerConversation,
    onRefresh: refreshActiveThread,
    onBotChanged: refreshBots,
    onAddRoutine: addSkillRoutine,
    voiceReady:
      Boolean(voiceStatus?.ready && voiceStatus.synthesize !== false) || browserVoiceReady, // SECONDFIRE: local-voice
    speakingMessageId,
    callHoldsSpeaker,
    onSpeak: speakMessage,
    onOpenComputer: computerControls.onOpenComputer,
    onReleaseComputer: computerControls.onReleaseComputer,
    onOpenImportSetup: openImportSetup,
    onOpenAgentImport: webAliasRestricted ? undefined : openAgentImport, // SECONDFIRE: web-alias-access
    onOpenApprovalSettings: openApprovalSettings,
  };
  const shell = (
    <BotsSidebarLayout
      userId={userId}
      collapsed={sidebar.collapsed}
      onCollapsedChange={sidebar.setCollapsedPref}
      onPreviewCollapsedChange={sidebar.setCollapsed}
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
          onSaved={(me, adopted) => setBootstrapMe((prev) => withSavedTimezone(prev, me, adopted))}
        />
      ) : null}
      <ShellSidebar
        scrollRef={inbox.scrollRef}
        isMobile={isMobileSidebar}
        mobileOpen={mobileSidebarOpen}
        setMobileOpen={setMobileSidebarOpen}
        density={botsSidebarDensity}
        collapsed={sidebar.collapsed}
        mini={sidebar.mini}
        setCollapsedPref={sidebar.setCollapsedPref}
        createMenuOpen={createMenuOpen}
        setCreateMenuOpen={setCreateMenuOpen}
        search={search}
        bots={bots}
        groups={groups}
        collapsedSidebarSections={collapsedSidebarSections}
        toggleSidebarSection={toggleSidebarSection}
        setPanel={setPanel}
        navigate={navigate}
        openNewSection={() => dialogs.setNewSectionTarget({ kind: "empty" })}
        setNewSpaceOpen={dialogs.setNewSpaceOpen}
        setCreateBotOpen={dialogs.setCreateBotOpen}
        chatMenu={chatMenu}
        pins={{ rpc, queries, enabled: Boolean(bootstrapMe?.spaceId), onOpenPage: pages.open }}
        roster={
          <SidebarRoster
            mini={sidebar.mini}
            searching={Boolean(search.query.trim())}
            inbox={sidebar.inbox}
            setFilter={scoped.setFilter} // SECONDFIRE: space-inbox-scope
            sidebarGroups={sidebar.sidebarGroups}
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
            active={active}
            activeGroup={activeGroup}
            botsSidebarDensity={botsSidebarDensity}
            dismissedRunErrorIds={composer.dismissedRunErrorIds}
            displayedRunError={composer.displayedRunError}
            draggedBotId={rosterDrop.draggedBotId}
            setDraggedBotId={rosterDrop.setDraggedBotId}
            chatMenu={chatMenu}
            reorderRosterBot={roster.reorderRosterBot}
            activeSnapshot={activeSnapshot}
          />
        }
        archived={
          <>
            <SnoozedChats
              snoozed={sidebar.snoozed}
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
          </>
        }
        footerLogos={footerLogos}
        user={session.data?.user}
        changelog={{ me: bootstrapMe, rpc, onMeUpdated: setBootstrapMe }}
        billingEnabled={bootstrapMe?.billingEnabled}
        // SECONDFIRE: pages
        navLinks={bootstrapMe?.navLinks ?? []}
        activeSpaceId={bootstrapMe?.spaceId}
        openSettings={openSettings}
        openIntegrations={
          webAliasRestricted ? undefined : () => setOverlay({ kind: "integrations" })
        } // SECONDFIRE: web-alias-access
        webAliasRestricted={webAliasRestricted} // SECONDFIRE: web-alias-access
        // SECONDFIRE: guests
        openSkills={
          canCreateSkills && !webAliasRestricted ? () => setOverlay({ kind: "skills" }) : undefined
        } // SECONDFIRE: web-alias-access
        openTemplates={() => setOverlay({ kind: "templates" })}
        openAgentImport={webAliasRestricted ? undefined : () => setOverlay({ kind: "import" })} // SECONDFIRE: web-alias-access
        openSpaceChat={openSpaceChat}
      />
      <ChatColumn
        onOpenMemoryPrivacy={() => openSettings("general")} // SECONDFIRE: memory
        pinTarget={groupId ? { groupId } : active ? { botId: active.id } : undefined}
        cartThreadId={view.shownThreadId}
        onJumpToMessage={jumpToReplyMessage}
        drawerOpen={mobileSidebarOpen}
        covered={computerChat.covered || (rightPanel.panelCoversChat && !computerChat.beside)}
        besideComputer={computerChat.beside}
        findOpen={findOpen}
        findInputRef={findInputRef}
        onCloseFind={closeFind}
        pointAsk={composer.pointAsk}
        header={
          <ChatHeader
            onBack={view.back}
            inGroup={inGroup}
            active={active}
            activeGroup={activeGroup}
            activeSnapshot={activeSnapshot}
            panelOpen={chatPanelOpen}
            onOpenNavigation={() => setMobileSidebarOpen(true)}
            onTogglePanel={toggleChatPanel}
          />
        }
        // SECONDFIRE: work-continuity
        workStatus={
          !inGroup && active && canCreateSkills && !webAliasRestricted ? ( // SECONDFIRE: web-alias-access
            <SecondfireWorkStatus
              botId={active.id}
              revision={`${activeSnapshot?.messages.at(-1)?.id ?? ""}:${activeSnapshot?.run?.status ?? ""}`}
              threadId={activeSnapshot?.threadId ?? ""}
            />
          ) : null
        }
        composer={<ChatComposerArea {...composerProps} />}
      >
        {showNewBotPrompt ? (
          <NewBotPrompt onCreate={() => dialogs.setCreateBotOpen(true)} />
        ) : (
          <HelperDetailsContext value={helper.context}>
            {/* SECONDFIRE: data-levels */}
            <OpenChatContent rpc={rpc} spaceId={openSpaceId} chat={activeSnapshot}>
              <Transcript key={activeSnapshot?.threadId} {...transcriptProps} floatingHeader />
            </OpenChatContent>
          </HelperDetailsContext>
        )}
      </ChatColumn>
      <PageViewHost />
      <CallCard onSettings={() => openSettings("voice")} />
      <LazyIncomingCall
        {...voice}
        bots={!pointAsk && bootstrapMe?.phoneCallsEnabled ? bots : []}
        onAnswered={(botId) => navigate(`/app/${botId}`)}
      />
      <ShellSidePanel
        helperPanel={helper.panel}
        sideChat={sideChats.panel({ composerOptions, composerProps, transcriptProps })}
        rpc={rpc}
        panel={panel}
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
        onCoversChat={rightPanel.setPanelCoversChat}
        onOverlays={rightPanel.setPanelOverlays}
        computerOpen={computerOpen}
        computerPanel={
          active ? (
            <ComputerPanel
              {...computerControls.panelProps(active)}
              sandboxProvider={bootstrapMe?.sandboxProvider}
              onRecovered={(sandboxProvider) => {
                setBootstrapMe((prev) => (prev ? { ...prev, sandboxProvider } : prev));
                computerControls.holdComputerRecovery();
              }}
              // SECONDFIRE: command-lab
              onAnswerProposal={(p, a) =>
                answerWebComputerProposal(rpc, active.id, p, a, () => refreshThread(active.id))
              }
              onOpenComputerSettings={
                bootstrapMe?.computerSettingsEnabled === true
                  ? () => openSettings("computer")
                  : undefined
              }
            />
          ) : null
        }
        routineList={routineList}
        routineEditorProps={routineEditorProps}
        openBot={openBot}
        onConnectModelProvider={(provider) => openSettings("models", null, provider)}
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
          me={bootstrapMe}
          spaces={spaces}
          discardChatAttachments={composer.discardThreadAttachments}
          clearOpenThread={thread.clearOpenThread}
          deleteRoutineDialogProps={deleteRoutineDialogProps}
          paletteActions={paletteActions}
        />
        <AppOverlays
          overlay={overlay}
          canCreateSkills={canCreateSkills} // SECONDFIRE: guests
          setOverlay={setOverlay}
          activeBotId={active?.id}
          activeBot={active}
          activeGroupId={inGroup ? groupId : undefined}
          activeThreadId={shownBotThreadId(active?.id, activeSnapshot, active?.threadId)}
          stdioEnabled={bootstrapMe?.mcpStdioEnabled === true}
          messagingEnabled={messagingSurfaceEnabled}
          onConnectedAppsChange={setFooterLogos}
          onOpenBot={openAndRefreshBot}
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
          peerBot={view.resolveBot}
          openNewSpace={(spaceId) => dialogs.setNewSpaceOpen({ spaceId })}
          onOpenBot={openAndRefreshBot}
        />
      </Suspense>

      <KeyboardShortcuts
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        host={{ desktop: Boolean(desktopBridge()), apple: isApplePlatform() }}
        dictation={Boolean(bootstrapMe?.phoneCallsEnabled)}
        modelPicker={chatPreferences.composerModelPicker}
      />
      {computerOpen && computerBot ? (
        <ComputerOverlay
          {...computerControls.overlayProps(computerBot)}
          {...computerChat.overlayProps}
          recordingSkill={recordingSkill}
          teachBusy={teachBusy}
          composerRunning={composerRunning}
          stopping={stopping}
          sendError={sendError}
          onStopTeaching={stopTeaching}
          onStopRun={() => void stopRun()}
          // SECONDFIRE: command-lab
          onConfirmCommand={(signal) =>
            rpc.computer
              .confirmCommand({ botId: computerBot.id, command: "scroll_down" }, { signal })
              .then(() => undefined)
          }
          // SECONDFIRE: command-lab
          onAnswerProposal={(p, a) =>
            answerWebComputerProposal(rpc, computerBot.id, p, a, () =>
              active?.id === computerBot.id
                ? refreshThread(computerBot.id)
                : rpc.computer.status({ botId: computerBot.id }).then((s) => {
                    computerState.commitComputer(s);
                    computerState.cacheComputerFor(computerBot.id, { computer: s });
                  }),
            )
          }
          onRefreshTeaching={refreshActiveTeaching}
        />
      ) : null}
    </BotsSidebarLayout>
  );

  return (
    <SpaceRpcProvider spaceId={openSpaceId}>
      <InboundOriginProvider value={bootstrapMe?.inboundOrigin}>
        <PagesProvider value={pages}>{shell}</PagesProvider>
      </InboundOriginProvider>
    </SpaceRpcProvider>
  );
}
