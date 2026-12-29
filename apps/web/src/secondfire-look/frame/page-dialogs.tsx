import type { Me, SpaceNavigation } from "@secondfire/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { authClient } from "../../lib/auth/auth";
import { desktopBridge } from "../../lib/platform/desktop";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient, useQueryUserId } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { createBotInSpace } from "../../pages/shell/bots/create-bot-in-space";
import type { ShellDialogsState } from "../../pages/shell/shell-dialogs";
import { KeyboardShortcuts, ShellDialogs, useShellDialogs } from "../../pages/shell/shell-dialogs";
import { AppOverlays, SettingsOverlays } from "../../pages/shell/shell-overlays";
import { isApplePlatform, useShellShortcuts } from "../../pages/shell/shell-shortcuts";
import { usePaletteActions } from "../../pages/shell/use-palette-actions";
import { useShellAccount } from "../../pages/shell/use-shell-account-secondfire";
import { useShellNavigation } from "../../pages/shell/use-shell-navigation";
import { useSpaceActions } from "../../pages/shell/use-space-actions";
import { openChatList, toggleChatList } from "../chats/chat-list-state";
import { rosterQuery, updateMe, updateRoster } from "../look-reads";
import { useOpenSpace } from "../open-space";
import { AccountPrompts } from "./account-prompts";

type Frame = {
  me: Me | undefined;
  roster: SpaceNavigation | undefined;
  queries: SpaceQueries;
  spaceId: string | null;
};

/**
 * Search, settings, new bot and the other panels on a page that is not a chat. They open over that
 * page, from the same addresses as in the chats, so no chat opens behind them and none is marked
 * as read. Only what listens for them is here until one opens.
 */
export function PageDialogs(frame: Frame) {
  const dialogs = useShellDialogs();
  const navigation = useShellNavigation();
  const [shortcuts, setShortcuts] = useState(false);
  useShellShortcuts({
    run: ({ type }) => {
      if (type === "command-menu") dialogs.setCommandPaletteOpen(true);
      else if (type === "new") dialogs.setCreateBotOpen(true);
      else if (type === "shortcuts") setShortcuts(true);
      else if (type === "toggle-sidebar" && window.innerWidth >= 768) toggleChatList();
      else if (type === "search" && window.innerWidth >= 768) openChatList({ search: true });
      else return false;
      return true;
    },
    onTyping: () => {},
  });
  const open =
    navigation.overlay !== null ||
    dialogs.commandPaletteOpen ||
    dialogs.createBotOpen ||
    Boolean(dialogs.newSpaceOpen) ||
    dialogs.newSectionTarget !== null ||
    dialogs.renameSectionTarget !== null ||
    dialogs.deleteSectionTarget !== null ||
    dialogs.deleteTarget !== null ||
    dialogs.deleteGroupTarget !== null ||
    dialogs.clearTarget !== null ||
    shortcuts;
  return (
    <>
      <AccountPrompts queries={frame.queries} />
      {open ? (
        <SpaceRpcProvider spaceId={frame.spaceId ?? undefined}>
          <OpenDialogs
            {...frame}
            dialogs={dialogs}
            navigation={navigation}
            shortcuts={shortcuts}
            setShortcuts={setShortcuts}
          />
        </SpaceRpcProvider>
      ) : null}
    </>
  );
}

function OpenDialogs({
  me,
  roster,
  queries,
  spaceId,
  dialogs,
  navigation: { navigate, navigationRevision, alive, overlay, setOverlay },
  shortcuts,
  setShortcuts,
}: Frame & {
  dialogs: ShellDialogsState;
  navigation: ReturnType<typeof useShellNavigation>;
  shortcuts: boolean;
  setShortcuts: (open: boolean) => void;
}) {
  const session = authClient.useSession();
  const openSpace = useOpenSpace();
  const { canCreateSkills, chatPreferences, webAliasRestricted } = useShellAccount(
    queries,
    useQueryUserId(),
    me,
  );
  const messaging = useQuery({
    ...queries.messaging.status.queryOptions(),
    enabled: me !== undefined && !webAliasRestricted,
  }).data;
  const messagingEnabled = Boolean(messaging?.enabled);
  const spaces = roster?.spaces ?? [];
  const refreshRoster = () =>
    queryClient.invalidateQueries({ queryKey: rosterQuery(queries).queryKey });
  const openBot = (bot: { id: string }) => {
    void refreshRoster();
    navigate(`/app/${bot.id}`);
  };
  const actions = useSpaceActions({
    alive,
    setSpaces: (next) =>
      updateRoster(queries, (current) => ({
        ...current,
        spaces: typeof next === "function" ? next(current.spaces) : next,
      })),
    refreshBots: refreshRoster,
    bootstrapMe: me,
    closePanel: () => {},
  });
  const paletteActions = usePaletteActions({
    me,
    canCreateSkills,
    messagingEnabled,
    onNewBot: () => dialogs.setCreateBotOpen(true),
    onNewGroup: () => {},
    onNewSection: () => dialogs.setNewSectionTarget({ kind: "empty" }),
    onNewSpace: () => dialogs.setNewSpaceOpen(true),
    onShortcuts: () => setShortcuts(true),
    setOverlay,
    openSettings: (section) => setOverlay({ kind: "settings", section, spaceId: null }),
    // A group is made in a panel beside a chat, and there is no chat here.
  }).filter((action) => action.id !== "new-group");
  const settingsSpaceId = overlay?.kind === "settings" ? overlay.spaceId : null;
  const settingsSpace = spaces.find((space) => space.id === (settingsSpaceId ?? spaceId)) ?? null;
  return (
    <>
      <ShellDialogs
        dialogs={dialogs}
        rpc={rpc}
        bots={roster?.current.bots ?? []}
        activeId={undefined}
        activeGroupId={undefined}
        alive={alive}
        navigate={navigate}
        setPanel={() => {}}
        refreshBots={refreshRoster}
        closeMobileSidebar={() => {}}
        createBot={(input, client) =>
          createBotInSpace({ ...input, spaceId: input.spaceId ?? spaceId ?? undefined }, client, {
            navigationRevision,
            openSpaceChat: (target, path) => {
              void refreshRoster();
              openSpace(target, path);
            },
            openCreatedBot: openBot,
            refreshBots: refreshRoster,
            startFocusPrompt: async () => {},
            closeDialog: () => dialogs.setCreateBotOpen(false),
          })
        }
        me={me}
        spaces={spaces}
        clearOpenThread={() => {}}
        discardChatAttachments={() => {}}
        deleteRoutineDialogProps={null}
        paletteActions={paletteActions}
      />
      <AppOverlays
        overlay={overlay}
        canCreateSkills={canCreateSkills}
        setOverlay={setOverlay}
        activeBotId={undefined}
        activeBot={undefined}
        activeGroupId={undefined}
        activeThreadId={undefined}
        stdioEnabled={me?.mcpStdioEnabled === true}
        messagingEnabled={messagingEnabled}
        onConnectedAppsChange={() => {}}
        onOpenBot={openBot}
      />
      <SettingsOverlays
        rpc={rpc}
        queries={queries}
        overlay={overlay}
        setOverlay={setOverlay}
        settingsSpace={settingsSpace}
        showSettings={settingsSpaceId === null || settingsSpace !== null}
        spaces={spaces}
        renameSpace={actions.renameSpace}
        removeSpace={actions.removeSpace}
        leftSpace={actions.leftSpace}
        refreshSpaces={refreshRoster}
        alive={alive}
        user={session.data?.user}
        refetchSession={() => session.refetch({ query: { disableCookieCache: true } })}
        bootstrapMe={me}
        setBootstrapMe={(update) => updateMe(queries, update)}
        messagingEnabled={messagingEnabled}
        peerConversation={null}
        setPeerConversation={() => {}}
        active={undefined}
        peerBot={() => undefined}
        openNewSpace={(target) => dialogs.setNewSpaceOpen({ spaceId: target })}
        onOpenBot={openBot}
      />
      <KeyboardShortcuts
        open={shortcuts}
        onOpenChange={setShortcuts}
        host={{ desktop: Boolean(desktopBridge()), apple: isApplePlatform() }}
        dictation={Boolean(me?.phoneCallsEnabled)}
        modelPicker={chatPreferences.composerModelPicker}
      />
    </>
  );
}
