/**
 * Koala: the two menus at the top of a chat (second look, 17/11/2026, sheet 52).
 * - The capsule with the agent's name opens «Nuova chat», the chats with that agent (a tick on
 *   the open one) and the agent's panel.
 * - The «…» key opens what belongs to this chat: model and effort (which used to sit in the
 *   field where one writes), sharing, renaming.
 * The original's header calls these with one line each (chat-header.tsx).
 */

import { useLingui } from "@lingui/react/macro";
import type { Bot, KoalaChatSummary } from "@rakazo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@rakazo/ui-web";
import {
  Check,
  Cpu,
  Gauge,
  Lock,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Share,
  Users,
  X,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cloneElement, useEffect, useState } from "react";
import { useKoalaAccessMutation } from "../../components/koala-access-ui";
import { KoalaRoleTag } from "./koala-agent-role";
import { koalaOpenCardHome } from "./koala-card-home";
import { setKoalaModelAnchor, useKoalaModelDoor } from "./koala-chat-model-door";
import { useKoalaChatsContext } from "./koala-chats-data";
import { KoalaChatRename, useKoalaChatTitle } from "./koala-chats-ui";
import type { KoalaDuoBot } from "./koala-officina-parts";
import { KoalaDuo, koalaTableWith } from "./koala-officina-parts";
import { formatRosterTime } from "./sidebar/sidebar-roster";

/**
 * The chats one agent holds for this person, in the order the menus list them: the person's own
 * (and the agent's activity), the ones shared with them, and the ones they may read only as a
 * supervisor. A chat read in supervision is never «shared with me»: opening it records a
 * supervisor's reading, so it stands in a group of its own that says whose it is.
 */
export function koalaAgentChats(
  chats: KoalaChatSummary[] | undefined,
  botId: string,
  /** Koala fork, team: a team's chats instead; an agent's own list leaves them out. */
  teamId?: string,
) {
  const all =
    chats?.filter((chat) =>
      teamId ? chat.team?.id === teamId : chat.botId === botId && !chat.team,
    ) ?? [];
  const others = all.filter((chat) => chat.kind === "personal" && !chat.owned);
  return {
    own: [
      ...all.filter((chat) => chat.kind === "personal" && chat.owned),
      ...all.filter((chat) => chat.kind === "primary"),
    ],
    shared: others.filter((chat) => !chat.oversight),
    supervised: others.filter((chat) => chat.oversight),
    /** Only the person's own chats are counted: a number must not tell of anyone else's. */
    count: all.filter((chat) => chat.kind === "personal" && chat.owned).length,
  };
}

/** The line under a chat read in supervision: whose chat it is. */
export function KoalaChatOwner({ chat }: { chat: KoalaChatSummary }) {
  const { t } = useLingui();
  if (!chat.oversight || chat.owned) return null;
  const owner = chat.ownerName;
  return (
    <span data-koala-chat-owner="" dir="auto">
      {t`${owner}'s chat`}
    </span>
  );
}

/**
 * One chat in a glass menu: its name, a tick when it is the open one, else when it was last
 * written in, as the list says it (the time today, «Yesterday», then the day). Renaming is in
 * the chat's own «…» (comparison, point 2).
 */
export function KoalaChatMenuRow({
  chat,
  open,
  onSelect,
}: {
  chat: KoalaChatSummary;
  open: boolean;
  onSelect: () => void;
}) {
  const { t } = useLingui();
  const title = useKoalaChatTitle()(chat);
  return (
    <DropdownMenuItem
      data-koala-chat-choice={chat.threadId}
      aria-current={open ? "page" : undefined}
      onClick={onSelect}
    >
      <span className="min-w-0 flex-1 truncate">
        {title}
        <KoalaChatOwner chat={chat} />
      </span>
      {open ? (
        <Check aria-hidden="true" data-koala-menu-tick />
      ) : chat.unread ? (
        <span role="img" aria-label={t`Unread`} data-koala-unread-dot />
      ) : (
        <time data-koala-menu-value dateTime={chat.updatedAt}>
          {formatRosterTime(chat.updatedAt)}
        </time>
      )}
    </DropdownMenuItem>
  );
}

/** What went wrong at the top of the chat: it can be closed, and leaves by itself after 8s. */
function KoalaChatTopError({ message }: { message: string | null }) {
  const { t } = useLingui();
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setShown(message);
    if (!message) return;
    const timer = window.setTimeout(() => setShown(null), 8000);
    return () => window.clearTimeout(timer);
  }, [message]);
  if (!shown) return null;
  return (
    <p role="alert" data-koala-chat-top-error>
      <span>{shown}</span>
      <button type="button" aria-label={t`Dismiss`} onClick={() => setShown(null)}>
        <X aria-hidden="true" />
      </button>
    </p>
  );
}

/**
 * Whether the open chat is private or shared: a small pill that stays under the capsule, so who
 * writes always sees it. A tap opens the sharing, as the pill beside the chat's name did.
 */
export function KoalaChatSharingPill() {
  const state = useKoalaChatsContext();
  const { t } = useLingui();
  const chat = state?.removed ? undefined : state?.chat;
  if (!state || !chat || chat.kind !== "personal" || !state.list.data?.multiPerson) return null;
  return (
    <button
      type="button"
      data-koala-chat-sharing={chat.shared ? "shared" : "private"}
      data-koala-press=""
      aria-label={chat.owned ? t`Share this chat` : t`Who can read this chat`}
      onClick={() => state.setSheet(true)}
      className="app-no-drag"
    >
      {chat.shared ? <Users aria-hidden="true" /> : <Lock aria-hidden="true" />}
      <span>
        {chat.shared
          ? t({ message: "Shared", context: "chat" })
          : t({ message: "Private", context: "chat" })}
      </span>
    </button>
  );
}

/**
 * Wraps the capsule with the agent's name. With an agent and its chats on hand the capsule opens
 * the menu; in a group, or before the chats are known, it keeps doing what the original does
 * (it opens the panel).
 */
export function KoalaChatNameMenu({
  inGroup,
  bot,
  panelOpen = false,
  onOpenPanel,
  children,
}: {
  inGroup: boolean;
  bot: (Pick<Bot, "id" | "name"> & KoalaDuoBot) | undefined;
  /** With the panel open the row only brings the card back to its home. */
  panelOpen?: boolean;
  onOpenPanel: () => void;
  children: ReactElement<{ onClick?: unknown; "aria-expanded"?: unknown; children?: ReactNode }>;
}) {
  const state = useKoalaChatsContext();
  const { t } = useLingui();
  const chatTitle = useKoalaChatTitle();
  const mutation = useKoalaAccessMutation();
  const [open, setOpen] = useState(false);
  const agent = bot ? state?.list.data?.agents.find((entry) => entry.id === bot.id) : undefined;
  // Koala fork, Officina (23/11/2026): in a table the capsule has the two koalas and the table's
  // title; a tap opens the sheet with who is at the table. Under it, «Mario e Johnny».
  const table = !inGroup && bot && state && !state.removed ? state.chat : undefined;
  if (table?.table && bot && state)
    return (
      <>
        {cloneElement(children, {
          onClick: () => state.setSheet(true),
          "aria-expanded": state.sheet,
          children: (
            <>
              <KoalaDuo bot={bot} size={30} />
              <span className="min-w-0">
                <span
                  data-koala-name=""
                  data-koala-table-name=""
                  className="block truncate text-body-lg font-medium text-foreground"
                  dir="auto"
                >
                  {chatTitle(table)}
                </span>
              </span>
            </>
          ),
        })}
        <div data-koala-chat-tags="" data-koala-table-with="">
          <KoalaRoleTag role={koalaTableWith(bot.name)} />
        </div>
      </>
    );
  if (inGroup || !bot || !state || state.removed || !agent) return children;
  // Koala fork, team: in a team's chat the menu is the team's.
  const team = state.chat?.team ?? null;
  const { own, shared, supervised } = koalaAgentChats(state.list.data?.chats, bot.id, team?.id);
  const agentName = team?.name ?? bot.name;
  const row = (chat: KoalaChatSummary) => (
    <KoalaChatMenuRow
      key={chat.threadId}
      chat={chat}
      open={state.threadId === chat.threadId}
      onSelect={() => state.select(chat)}
    />
  );
  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          // The capsule says whether its own menu is open (it no longer speaks for the panel).
          render={cloneElement(children, { onClick: undefined, "aria-expanded": open })}
        />
        <DropdownMenuContent
          data-koala-glass-menu="chats"
          align="center"
          sideOffset={10}
          className="w-[288px]"
        >
          {agent.canCreate ? (
            <>
              <DropdownMenuItem
                data-koala-menu-action="new-chat"
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.run(() =>
                    team ? state.createTeamChat(team.id) : state.create(bot.id),
                  )
                }
              >
                <Plus aria-hidden="true" />
                {t`New chat`}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}
          {own.length ? (
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t`Chats with ${agentName}`}</DropdownMenuLabel>
              {own.map(row)}
            </DropdownMenuGroup>
          ) : null}
          {shared.length ? (
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t`Shared with me`}</DropdownMenuLabel>
              {shared.map(row)}
            </DropdownMenuGroup>
          ) : null}
          {supervised.length ? (
            <DropdownMenuGroup data-koala-chats-supervised="">
              <DropdownMenuLabel>{t`Under supervision`}</DropdownMenuLabel>
              {supervised.map(row)}
            </DropdownMenuGroup>
          ) : null}
          {agent.canCreate ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                data-koala-menu-action="panel"
                onClick={() => {
                  koalaOpenCardHome();
                  if (!panelOpen) onOpenPanel();
                }}
              >
                <Users aria-hidden="true" />
                {t`Agent panel`}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <KoalaChatSharingPill />
      <KoalaChatTopError message={mutation.error} />
    </>
  );
}

/**
 * The keys at the top right of a chat: «New chat» (one touch, on a phone and on a wide screen),
 * on a wide screen the one that opens the panel (on a phone the panel is in the capsule's menu),
 * then «…».
 */
export function KoalaChatEndKeys({
  inGroup,
  panelOpen,
  onTogglePanel,
}: {
  inGroup: boolean;
  panelOpen: boolean;
  onTogglePanel: () => void;
}) {
  const state = useKoalaChatsContext();
  const door = useKoalaModelDoor();
  const { t } = useLingui();
  const mutation = useKoalaAccessMutation();
  const [renaming, setRenaming] = useState<KoalaChatSummary | null>(null);
  const chat = inGroup || state?.removed ? undefined : state?.chat;
  const personal = chat?.kind === "personal";
  const canShare = Boolean(personal && state?.list.data?.multiPerson);
  const canRename = Boolean(personal && chat?.owned && !chat?.readOnly);
  const hasMenu = Boolean(door) || canShare || canRename;
  const botId = inGroup || state?.removed ? undefined : state?.botId;
  const canCreate = Boolean(
    botId && state?.list.data?.agents.find((entry) => entry.id === botId)?.canCreate,
  );
  return (
    <>
      {state && botId && canCreate ? (
        <Button
          variant="floating"
          size="icon-lg"
          data-koala-glass="round"
          data-testid="koala-new-chat"
          aria-label={t`New chat`}
          disabled={mutation.busy}
          onClick={() =>
            void mutation.run(() =>
              // Koala fork, team: in a team's chat «Nuova chat» opens another chat with the team.
              chat?.team ? state.createTeamChat(chat.team.id) : state.create(botId),
            )
          }
          className="app-no-drag"
        >
          <Plus aria-hidden="true" />
        </Button>
      ) : null}
      <Button
        variant="floating"
        size="icon-lg"
        data-koala-glass="round"
        data-testid="koala-panel-key"
        aria-label={inGroup ? t`Group settings` : t`Agent panel`}
        aria-expanded={panelOpen}
        onClick={() => {
          if (!panelOpen && !inGroup) koalaOpenCardHome();
          onTogglePanel();
        }}
        className="app-no-drag hidden md:inline-flex"
      >
        <PanelRight aria-hidden="true" />
      </Button>
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                ref={setKoalaModelAnchor}
                variant="floating"
                size="icon-lg"
                data-koala-glass="round"
                data-testid="koala-chat-more"
                aria-label={t`More`}
                className="app-no-drag"
              />
            }
          >
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            data-koala-glass-menu="chat"
            align="end"
            sideOffset={10}
            className="w-[288px]"
          >
            {door ? (
              <>
                <DropdownMenuItem data-koala-menu-action="model" onClick={door.open}>
                  <Cpu aria-hidden="true" />
                  <span className="flex-1">{t`Model`}</span>
                  {door.model ? <span data-koala-menu-value>{door.model}</span> : null}
                </DropdownMenuItem>
                {door.effort ? (
                  <DropdownMenuItem data-koala-menu-action="effort" onClick={door.open}>
                    <Gauge aria-hidden="true" />
                    <span className="flex-1">{t`Reasoning effort`}</span>
                    <span data-koala-menu-value>{door.effort}</span>
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
            {door && (canShare || canRename) ? <DropdownMenuSeparator /> : null}
            {canShare && chat ? (
              <DropdownMenuItem
                data-koala-menu-action="share"
                onClick={() => state?.setSheet(true)}
              >
                <Share aria-hidden="true" />
                {chat.owned ? t`Share this chat` : t`Who can read this chat`}
              </DropdownMenuItem>
            ) : null}
            {canRename && chat ? (
              <DropdownMenuItem data-koala-menu-action="rename" onClick={() => setRenaming(chat)}>
                <Pencil aria-hidden="true" />
                {t`Rename chat`}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <KoalaChatTopError message={mutation.error} />
      {renaming ? <KoalaChatRename chat={renaming} onClose={() => setRenaming(null)} /> : null}
    </>
  );
}
