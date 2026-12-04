import { useLingui } from "@lingui/react/macro";
import type { Bot, Group, ThreadSnapshot } from "@rakazo/contracts";
import { MEETING_CALENDAR_RETURN_PARAM } from "@rakazo/contracts";
import { BotAvatar, Button, GroupAvatar } from "@rakazo/ui-web";
import { ChevronLeft, Gift, Phone, Video } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useBilling } from "../../../components/billing/SubscriptionGate";
import { IconTooltip } from "../../../components/IconTooltip";
import { InviteDialog } from "../../../components/spaces/InviteDialog";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { KoalaChatTags } from "../koala-chat-tags";
import { KoalaChatEndKeys, KoalaChatNameMenu } from "../koala-chat-top";
import { useKoalaChatsContext } from "../koala-chats-data";
import type { KoalaTeamFaceBot } from "../koala-team-faces";
import { koalaTeamFaces } from "../koala-team-faces";
import { useKoalaTeams } from "../koala-teams";
import { MessagePinsMenu } from "./message-pins";

const MeetingsDialog = lazy(() => import("../meetings/meetings-dialog"));

/** The floating header over the transcript: navigation, the chat's name, call and invite. */
export function ChatHeader({
  inGroup,
  active,
  activeGroup,
  activeSnapshot,
  koalaBots,
  phoneCallsEnabled,
  meetingsEnabled,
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
  /** Koala fork: the space's agents, for the koalas of a team's chat. */
  koalaBots?: readonly KoalaTeamFaceBot[];
  phoneCallsEnabled: boolean;
  meetingsEnabled?: boolean;
  /** False while the voice status loads or no voice is connected; the button then opens voice settings. */
  voiceReady: boolean;
  inCall: boolean;
  panelOpen: boolean;
  onOpenNavigation: () => void;
  onTogglePanel: () => void;
  onCall: (bot: Bot) => void;
}) {
  const { t } = useLingui();
  // Koala fork, team: a team's chat is named after the team.
  const koalaChats = useKoalaChatsContext();
  const koalaTeam = inGroup || koalaChats?.removed ? null : koalaChats?.chat?.team;
  const koalaTeamView = useKoalaTeams().data?.teams.find((team) => team.id === koalaTeam?.id);
  const koalaTeamMembers = koalaTeamView?.members.length;
  // Integrazione del 21/11/2026 (bozza della testata): a team's chat shows the team's koalas
  // overlapped, the leader in front, as the sidebar does.
  const koalaFaces = koalaTeamView ? koalaTeamFaces(koalaTeamView, koalaBots ?? []) : [];
  const referral = useBilling().status?.referral;
  const [inviteOpen, setInviteOpen] = useState(false);
  const macChrome = windowChromeKind(desktopBridge()) === "darwin";
  return (
    <div
      data-testid="chat-header"
      data-koala-chat-header
      className="pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-3 py-[13px] md:px-[22px] [&_button]:pointer-events-auto"
    >
      <div data-koala-chat-header-start="" className="flex items-center">
        {macChrome ? <WindowChrome className="md:hidden" /> : null}
        <Button
          variant="floating"
          size="icon-lg"
          data-navigation-trigger=""
          aria-label={t`Open navigation`}
          onClick={onOpenNavigation}
          data-koala-glass="round"
          className="app-no-drag md:hidden"
        >
          {/* Koala: on a phone the list of agents is a whole page; this key goes back to it. */}
          <ChevronLeft aria-hidden="true" />
        </Button>
        <MessagePinsMenu />
      </div>
      {/* Koala: the capsule opens «Nuova chat», the agent's chats and the panel. */}
      <div data-koala-chat-title="">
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
            ) : koalaFaces.length ? (
              <GroupAvatar members={koalaFaces} size={28} />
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
                  : (koalaTeam?.name ?? active?.name ?? t`Select a bot`)}
              </span>
            </span>
          </Button>
        </KoalaChatNameMenu>
        {/* Koala fork, nome e ruolo: the role and the team under the name, as in the drafts. */}
        <KoalaChatTags inGroup={inGroup} bot={active} teamMembers={koalaTeamMembers} />
      </div>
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
              <Phone strokeWidth={1.75} className="size-4.5" />
            </Button>
          </IconTooltip>
        ) : null}
        {meetingsEnabled && !inGroup && active ? (
          <MeetingsControl key={active.id} botId={active.id} />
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
              <Gift strokeWidth={1.75} className="size-4.5" />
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

function MeetingsControl({ botId }: { botId: string }) {
  const { t } = useLingui();
  const { botId: routeBotId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const returningToCalendar =
    routeBotId === botId && searchParams.get(MEETING_CALENDAR_RETURN_PARAM) === "1";
  const [view, setView] = useState<"closed" | "meetings" | "calendar">(
    returningToCalendar ? "calendar" : "closed",
  );
  useEffect(() => {
    if (!returningToCalendar) return;
    const next = new URLSearchParams(searchParams);
    next.delete(MEETING_CALENDAR_RETURN_PARAM);
    setSearchParams(next, { replace: true });
  }, [returningToCalendar, searchParams, setSearchParams]);
  return (
    <>
      <IconTooltip label={t`Meetings`}>
        <Button
          variant="floating"
          size="icon-lg"
          aria-label={t`Meetings`}
          onClick={() => setView("meetings")}
          className="app-no-drag"
        >
          <Video strokeWidth={1.75} className="size-4.5" />
        </Button>
      </IconTooltip>
      {view !== "closed" ? (
        <Suspense>
          <MeetingsDialog
            botId={botId}
            showCalendar={view === "calendar"}
            onClose={() => setView("closed")}
          />
        </Suspense>
      ) : null}
    </>
  );
}
