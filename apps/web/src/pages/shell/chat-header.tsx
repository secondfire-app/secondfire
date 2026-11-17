import { useLingui } from "@lingui/react/macro";
import type { Bot, Group, ThreadSnapshot } from "@rakazo/contracts";
import { BotAvatar, Button, GroupAvatar } from "@rakazo/ui-web";
import { ChevronDown, ChevronLeft, Gift, Phone } from "lucide-react";
import { useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { InviteDialog } from "../../components/InviteDialog";
import { useBilling } from "../../components/SubscriptionGate";
import { desktopBridge, windowChromeKind } from "../../lib/desktop";
import { WindowChrome } from "../WindowChrome";
import { KoalaChatEndKeys, KoalaChatNameMenu } from "./koala-chat-top";

/** The floating header over the transcript: navigation, the chat's name, call and invite. */
export function ChatHeader({
  inGroup,
  active,
  activeGroup,
  activeSnapshot,
  phoneCallsEnabled,
  voiceReady,
  inCall,
  panelOpen,
  onOpenNavigation,
  onTogglePanel,
  onCall,
}: {
  inGroup: boolean;
  active: Bot | undefined;
  activeGroup: Group | undefined;
  activeSnapshot: ThreadSnapshot | null;
  phoneCallsEnabled: boolean;
  /** False while the voice status loads or no voice is connected; the button then opens voice settings. */
  voiceReady: boolean;
  inCall: boolean;
  panelOpen: boolean;
  onOpenNavigation: () => void;
  onTogglePanel: () => void;
  onCall: (bot: Bot) => void;
}) {
  const { t } = useLingui();
  const referral = useBilling().status?.referral;
  const [inviteOpen, setInviteOpen] = useState(false);
  const macChrome = windowChromeKind(desktopBridge()) === "darwin";
  return (
    <div
      data-koala-chat-header
      className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-3 py-[13px] md:px-[22px] [&_button]:pointer-events-auto"
    >
      <div data-koala-chat-header-start="" className="flex items-center">
        {macChrome ? <WindowChrome className="md:hidden" /> : null}
        <Button
          variant="floating"
          size="icon-lg"
          aria-label={t`Open navigation`}
          onClick={onOpenNavigation}
          data-koala-glass="round"
          className="app-no-drag md:hidden"
        >
          {/* Koala: on a phone the list of agents is a whole page; this key goes back to it. */}
          <ChevronLeft aria-hidden="true" />
        </Button>
      </div>
      {/* Koala: the capsule opens «Nuova chat», the agent's chats and the panel. */}
      <KoalaChatNameMenu
        inGroup={inGroup}
        bot={active}
        panelOpen={panelOpen}
        onOpenPanel={onTogglePanel}
      >
        <Button
          variant="floating"
          data-testid="bot-settings-trigger"
          data-koala-glass="capsule"
          aria-expanded={panelOpen}
          onClick={onTogglePanel}
          className="app-no-drag h-auto min-w-0 gap-2 py-1 ps-1 pe-3.5"
        >
          {inGroup ? (
            <GroupAvatar
              members={activeSnapshot?.members ?? activeGroup?.members ?? []}
              size={28}
            />
          ) : active ? (
            <BotAvatar
              avatarSet={active.avatarSet}
              koalaAppearance={active.koalaAppearance}
              color={active.color}
              identity={active.id}
              size={28}
              status={active.status}
            />
          ) : null}
          <span className="min-w-0">
            <span
              data-koala-name
              className="block truncate text-body-lg font-medium text-foreground"
              dir="auto"
            >
              {inGroup
                ? (activeGroup?.name ?? activeSnapshot?.groupName ?? t`Group`)
                : (active?.name ?? t`Select a bot`)}
            </span>
          </span>
          {/* Koala: the name opens the agent's panel; the arrow says so. */}
          <ChevronDown aria-hidden="true" strokeWidth={1.6} className="koala-head-arrow" />
        </Button>
      </KoalaChatNameMenu>
      <div className="flex items-center justify-self-end gap-2">
        {phoneCallsEnabled && !inGroup && active ? (
          <IconTooltip label={inCall ? t`Open call` : t`Call`}>
            <Button
              variant="floating"
              size="icon-lg"
              data-testid="call-button"
              aria-label={inCall ? t`Open call` : t`Call`}
              onClick={() => onCall(active)}
              data-active={inCall ? "" : undefined}
              data-voice-ready={voiceReady ? "" : undefined}
              data-koala-glass="round"
              className="app-no-drag"
            >
              <Phone strokeWidth={1.6} className="size-[17px]" />
            </Button>
          </IconTooltip>
        ) : null}
        {referral && !inGroup && active ? (
          <IconTooltip label={t`Invite a friend`}>
            <Button
              variant="floating"
              size="icon-lg"
              aria-label={t`Invite a friend`}
              onClick={() => setInviteOpen(true)}
              data-koala-glass="round"
              className="app-no-drag"
            >
              <Gift strokeWidth={1.6} className="size-[17px]" />
            </Button>
          </IconTooltip>
        ) : null}
        <KoalaChatEndKeys inGroup={inGroup} panelOpen={panelOpen} onTogglePanel={onTogglePanel} />
      </div>
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </div>
  );
}
