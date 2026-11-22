/**
 * Koala: the agent's card as the second look draws it (17/11/2026, sheets 43 and 54). The card's
 * home is the fork's: the koala, the name, the role, the state and «Edit», then groups of rows.
 * Every row presents something the product already holds and opens what the original already
 * has (its views of the panel, the chats, Memoria, the model choice). A row shows a value only
 * when the person may see it with today's rules; where the value is not on hand, it shows none.
 */

import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ComputerStatus, KoalaChatSummary, MemorySheet } from "@rakazo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Switch,
} from "@rakazo/ui-web";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  FileText,
  Library,
  MessageCircle,
  Monitor,
  Plus,
  Repeat,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { isValidElement, useEffect, useId, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { useKoalaAccessRow } from "../../components/koala-access-row";
import { getMemorySheetsEnabled, subscribeLabs } from "../../lib/bootstrap";
import { compactRosterStatusLabel } from "../../lib/chat/roster-status";
import { runsOnUserMachine } from "../../lib/computers/computer-sandbox";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { KoalaRoleTag } from "./koala-agent-role";
import type { KoalaCardIdentityBot } from "./koala-card-identity";
import { KoalaCardIdentity } from "./koala-card-identity";
import { KoalaChatMenuRow, koalaAgentChats } from "./koala-chat-top";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaListPage } from "./koala-look";

/** The views of the original's panel a row can open. */
export type KoalaCardView = "computer" | "routines" | "pages" | "checks";

type ComputerProps = {
  computer?: Pick<ComputerStatus, "state" | "kind" | "runsOnUserMachine"> | null;
  booting?: boolean;
  computerBooting?: unknown;
  computerScreenError?: unknown;
};

/**
 * The computer's state for its row, read from the computer block the panel already receives
 * (as koalaComputersOff reads the server's provider from it): no new value travels through the
 * shell. Null when there is no such block, or the computer is the person's own machine.
 */
export function koalaCardComputerState(
  computer: ReactNode,
): "asleep" | "awake" | "starting" | "error" | null {
  if (!isValidElement<ComputerProps>(computer)) return null;
  // The block's props are the original's: if it renames them, the card names nothing rather
  // than guess («Asleep» would be said wrongly).
  if (!("computer" in (computer.props as object))) return null;
  const { computer: status, booting, computerBooting, computerScreenError } = computer.props;
  if (status && runsOnUserMachine(status)) return null;
  if (computerScreenError || status?.state === "error") return "error";
  if (booting || computerBooting || status?.state === "booting") return "starting";
  if (status?.state === "running") return "awake";
  // No computer yet, or one stopped or suspended: asleep. Any other state is not named.
  if (!status || status.state === "stopped" || status.state === "suspended") return "asleep";
  return null;
}

/**
 * The panel's previews of the computer and the routines (the original's home) are not drawn:
 * the card's rows open the whole views instead. Kept as a switch so the original's code stays.
 */
export const KOALA_CARD_PREVIEWS = false;

/** The koala at the top of the card: 128 on a phone, 96 in the panel of a wide screen. */
export function useKoalaCardKoala(): number {
  return useKoalaListPage() ? 128 : 96;
}

/** From an inner view back to the card's home. */
export function KoalaCardBack({ onBack }: { onBack: () => void }) {
  const { t } = useLingui();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-koala-glass="round"
      data-koala-card-back=""
      aria-label={t`Back`}
      onClick={onBack}
    >
      <ChevronLeft aria-hidden="true" />
    </Button>
  );
}

/**
 * The agent's state in a word, from the state the product already knows: at work, waiting for
 * an answer or for the person, in error, or at rest.
 */
export function koalaCardState(status: string, atRest: string): { label: string; busy: boolean } {
  const label = compactRosterStatusLabel(status);
  return label ? { label, busy: true } : { label: atRest, busy: false };
}

/**
 * Under the koala: the agent's name (it stays editable in place), its role as a label (or, for an
 * agent without a role, its description in one line, as before), the «Edit» pill, which opens
 * the card's settings, and the state.
 */
export function KoalaCardName({
  name,
  duty,
  role,
  status,
  onEdit,
  extra,
  hint,
}: {
  name: ReactNode;
  /** The agent's description, shown in one line when the agent has no role. */
  duty: string | null | undefined;
  /** Koala fork, nome e ruolo: the role, a label under the name. */
  role?: string | null;
  status?: string;
  /** Given where the person may edit the agent: «Edit» opens the card's settings. */
  onEdit?: () => void;
  /** Pills after the state (a member's «Limited access»). */
  extra?: ReactNode;
  /**
   * Koala fork, nome dalla scheda: under the name of an agent without a person's name, the quiet
   * line «Dagli un nome» (KoalaNameHint), for who may change the agent.
   */
  hint?: ReactNode;
}) {
  const { t } = useLingui();
  const line = duty?.trim();
  const state = status === undefined ? null : koalaCardState(status, t`Asleep`);
  return (
    <div data-koala-card-name="">
      {name}
      {role?.trim() ? (
        <KoalaRoleTag role={role} size="card" />
      ) : line ? (
        <p data-koala-card-role="" dir="auto">
          {line}
        </p>
      ) : null}
      {hint}
      <div data-koala-card-pills="">
        {onEdit ? (
          <button type="button" data-koala-card-pill="edit" data-koala-press="" onClick={onEdit}>
            {t`Edit`}
          </button>
        ) : null}
        {state ? (
          <span data-koala-card-pill="state" data-koala-busy={state.busy ? "" : undefined}>
            <i aria-hidden="true" />
            {state.label}
          </span>
        ) : null}
        {extra}
      </div>
    </div>
  );
}

/**
 * One row of a group: a sign, a name, a value on the right when there is one, an arrow. Without
 * `onOpen` it is only a value: no key, no arrow.
 */
function Row({
  icon,
  label,
  value,
  action,
  onOpen,
}: {
  icon: ReactNode;
  label: ReactNode;
  value?: ReactNode;
  action: string;
  onOpen?: () => void;
}) {
  if (!onOpen)
    return (
      <div data-koala-card-row={action} data-koala-card-row-static="">
        {icon}
        <span data-koala-card-row-label="">{label}</span>
        {value !== undefined && value !== null && value !== "" ? (
          <span data-koala-card-row-value="">{value}</span>
        ) : null}
      </div>
    );
  return (
    <button type="button" data-koala-card-row={action} data-koala-row="card" onClick={onOpen}>
      {icon}
      <span data-koala-card-row-label="">{label}</span>
      {value !== undefined && value !== null && value !== "" ? (
        <span data-koala-card-row-value="">{value}</span>
      ) : null}
      <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
    </button>
  );
}

/**
 * Memoria, where it is on. The card asks nothing of its own: the number of the agent's sheets
 * would need the list Memoria asks for, so the row has no number and opens Memoria.
 */
function MemoryRow({ onLeave }: { onLeave?: () => void }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  return (
    <Row
      action="memory"
      icon={<Library aria-hidden="true" />}
      label={t`Memory`}
      onOpen={() => {
        navigate("/app/memory");
        onLeave?.();
      }}
    />
  );
}

/**
 * The card's groups of rows.
 * - First group: who can use the agent, its chats, its activity, its sheets in Memoria.
 * - «How it works»: computer, routines, pages, checks, model.
 * - Notifications, with the switch the product already has.
 */
export function KoalaCardRows({
  bot,
  computer,
  routinesActive,
  checksLabel,
  pages = true,
  notify,
  onNotify,
  onView,
  model,
  modelControl,
  onLeave,
  access: accessOverride,
  more = [],
  onRole,
  onName,
}: {
  /** With its description and instructions, the role sheet proposes roles from them. */
  bot: KoalaCardIdentityBot;
  /**
   * Koala fork, nome e ruolo: changes the agent's role from its row, for who may change the
   * agent; without it the row is only a value.
   */
  onRole?: (role: string) => Promise<unknown>;
  /** Koala fork, nome dalla scheda: changes the agent's name from its row, in the same way. */
  onName?: (name: string) => Promise<unknown>;
  /** The panel's computer block; its row shows when there is one (computers on, and allowed). */
  computer?: ReactNode;
  /**
   * How many routines are active: undefined where the person has no routines to see (no row),
   * null where the number is not on hand (a row without a value).
   */
  routinesActive?: number | null;
  /** The checks' name as the panel writes it; no row when the person has no checks to see. */
  checksLabel?: ReactNode;
  /** Whether the person may see the agent's pages. */
  pages?: boolean;
  /** The notifications switch, where the person may change the agent's settings. */
  notify?: boolean;
  onNotify?: (checked: boolean) => void;
  onView: (view: KoalaCardView) => void;
  /**
   * The agent's model (not the open chat's: that stays in the chat's «…»). `open` leads to the
   * agent's setting, for who may change it; without it the row is only a value.
   */
  model?: { label: string | null; open?: () => void } | null;
  /**
   * The agent's own model choice (ModelRow), drawn as the «Modello» row of «Come lavora»: the
   * model is chosen once in the card (comparison v3, point A). In place of `model`.
   */
  modelControl?: ReactNode;
  /** Leaves the card for the chat (on a phone the card covers it). */
  onLeave: () => void;
  /**
   * The first row for someone who does not manage the agent (their own access). Left out, the
   * row is «Who can use it», as the access panel offers it to who manages the agent.
   */
  access?: { label: ReactNode; value: string | null; open: () => void } | null;
  /** Rows that open the member's own views, at the head of «How it works». */
  more?: Array<{ id: string; icon: ReactNode; label: ReactNode; onOpen: () => void }>;
}) {
  const { t } = useLingui();
  const managed = useKoalaAccessRow();
  const access =
    accessOverride === undefined
      ? managed && { label: t`Who can use it`, value: managed.value, open: managed.open }
      : accessOverride;
  const state = useKoalaChatsContext();
  // Memoria is a feature of the deployment: where it is off, its row is not drawn.
  const memory = useSyncExternalStore(subscribeLabs, getMemorySheetsEnabled, () => false);
  const phone = useKoalaListPage();
  // The same name as the original's switch it replaces (bot-panel's «-notify-finish»).
  const notifyId = `${useId()}-notify-finish`;
  const agent = state?.list.data?.agents.find((entry) => entry.id === bot.id);
  const { own, shared, supervised, count: mine } = koalaAgentChats(state?.list.data?.chats, bot.id);
  const activity = own.find((chat) => chat.kind === "primary");
  const go = (chat: KoalaChatSummary) => {
    state?.select(chat);
    if (phone) onLeave();
  };
  const chatRow = (chat: KoalaChatSummary) => (
    <KoalaChatMenuRow
      key={chat.threadId}
      chat={chat}
      open={state?.threadId === chat.threadId}
      onSelect={() => go(chat)}
    />
  );
  const agentName = bot.name;
  const computerState = koalaCardComputerState(computer);
  const computerLabel =
    computerState === "awake"
      ? t`Awake`
      : computerState === "starting"
        ? t`Starting…`
        : computerState === "error"
          ? t`Error`
          : computerState === "asleep"
            ? t`Asleep`
            : undefined;
  const routinesLabel =
    routinesActive === undefined || routinesActive === null
      ? undefined
      : routinesActive
        ? plural(routinesActive, { one: "# active", other: "# active" })
        : t({ message: "None", context: "routines" });
  return (
    <div data-koala-card-body="">
      {/* Koala fork, nome e ruolo (draft 4): name, role and team, at the head of the card, only
          for who may change the agent. A limited member does not change name and role: for them
          this part is not there, and they read name and role in the card's head only. */}
      {onRole ? <KoalaCardIdentity bot={bot} onRole={onRole} onName={onName} /> : null}
      <div data-koala-card-group="">
        {access ? (
          <Row
            action="access"
            icon={<Users aria-hidden="true" />}
            label={access.label}
            value={access.value}
            onOpen={access.open}
          />
        ) : null}
        {state && agent ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<button type="button" data-koala-card-row="chats" data-koala-row="card" />}
            >
              <MessageCircle aria-hidden="true" />
              <span data-koala-card-row-label="">{t`Chat`}</span>
              {mine ? <span data-koala-card-row-value="">{mine}</span> : null}
              <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
            </DropdownMenuTrigger>
            <DropdownMenuContent data-koala-glass-menu="chats" align="end" className="w-[288px]">
              {agent.canCreate ? (
                <>
                  <DropdownMenuItem
                    data-koala-menu-action="new-chat"
                    onClick={() => {
                      void state.create(bot.id);
                      if (phone) onLeave();
                    }}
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
                  {own.map(chatRow)}
                </DropdownMenuGroup>
              ) : null}
              {shared.length ? (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t`Shared with me`}</DropdownMenuLabel>
                  {shared.map(chatRow)}
                </DropdownMenuGroup>
              ) : null}
              {supervised.length ? (
                <DropdownMenuGroup data-koala-chats-supervised="">
                  <DropdownMenuLabel>{t`Under supervision`}</DropdownMenuLabel>
                  {supervised.map(chatRow)}
                </DropdownMenuGroup>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {activity ? (
          <Row
            action="activity"
            icon={<Clock aria-hidden="true" />}
            label={t`Agent activity`}
            onOpen={() => go(activity)}
          />
        ) : null}
        {memory ? <MemoryRow onLeave={phone ? onLeave : undefined} /> : null}
      </div>
      <p data-koala-card-label="">{t`How it works`}</p>
      <div data-koala-card-group="">
        {more.map((row) => (
          <Row key={row.id} action={row.id} icon={row.icon} label={row.label} onOpen={row.onOpen} />
        ))}
        {computer ? (
          <Row
            action="computer"
            icon={<Monitor aria-hidden="true" />}
            label={t`Computer`}
            value={computerLabel}
            onOpen={() => onView("computer")}
          />
        ) : null}
        {routinesActive !== undefined ? (
          <Row
            action="routines"
            icon={<Repeat aria-hidden="true" />}
            label={t`Routines`}
            value={routinesLabel}
            onOpen={() => onView("routines")}
          />
        ) : null}
        {pages ? (
          <Row
            action="pages"
            icon={<FileText aria-hidden="true" />}
            label={t`Pages`}
            onOpen={() => onView("pages")}
          />
        ) : null}
        {checksLabel ? (
          <Row
            action="checks"
            icon={<ShieldCheck aria-hidden="true" />}
            label={checksLabel}
            onOpen={() => onView("checks")}
          />
        ) : null}
        {modelControl ? (
          <div data-koala-card-row="model" data-koala-card-control="">
            <Cpu aria-hidden="true" />
            <div data-koala-card-control-body="">{modelControl}</div>
          </div>
        ) : model ? (
          <Row
            action="model"
            icon={<Cpu aria-hidden="true" />}
            label={t`Model`}
            value={model.label}
            onOpen={model.open}
          />
        ) : null}
      </div>
      {notify !== undefined && onNotify ? (
        <div data-koala-card-group="">
          <div data-koala-card-row="notify">
            <Bell aria-hidden="true" />
            <label htmlFor={notifyId} data-koala-card-row-label="">
              {t`Notifications`}
            </label>
            <Switch id={notifyId} checked={notify} onCheckedChange={onNotify} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
