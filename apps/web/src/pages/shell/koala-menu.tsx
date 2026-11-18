/**
 * Koala: the list of agents as the second look draws it (17/11/2026, sheet 40). On a phone it is
 * a whole page: a row per agent with its koala, its name, its last sentence and the time; a tap
 * opens the last chat with that agent; «2 chat» says there are more. The original's roster and
 * header call these with one line each.
 */

import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Bot, KoalaChatSummary } from "@rakazo/contracts";
import {
  BotAvatar,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  LogoAvatar,
} from "@rakazo/ui-web";
import { Check, MessageCircle, MoreHorizontal, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOrganizations } from "../../lib/spaces/organizations";
import { KoalaChatOwner, koalaAgentChats } from "./koala-chat-top";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaChatTitle } from "./koala-chats-ui";
import { KOALA_PRODUCT_NAME, koalaSpaceLabel, useKoalaListPage } from "./koala-look";

/**
 * The person's own chats with one agent. Chats others shared with them, and the ones they may
 * read as a supervisor, are not theirs: they are never counted here and never opened by a tap
 * on the agent (opening one records a reading), only by choosing them by name.
 */
const ownChats = (chats: KoalaChatSummary[] | undefined, botId: string) =>
  chats?.filter((chat) => chat.botId === botId && chat.kind === "personal" && chat.owned) ?? [];

/**
 * What the roster asks for each row: the koala's size. A tap on the row opens the agent's own
 * address, and the server chooses the person's chat, as it always did.
 */
export function useKoalaAgentRow() {
  const phone = useKoalaListPage();
  return {
    /** 48 on a phone's full-page list, 40 in a wide screen's column; the original's elsewhere. */
    avatar: (mini: boolean, compact: boolean) => (mini ? 40 : compact ? 28 : phone ? 48 : 40),
  };
}

/**
 * On a phone the list covers the chat: a tap on the row of the agent that is already open goes
 * nowhere new, so it closes the list.
 */
export function koalaCloseListOnOpenRow(target: EventTarget | null, close: () => void) {
  if (target instanceof Element && target.closest('[data-koala-row][aria-current="page"]')) close();
}

/** Listens for that tap (or the keyboard's Enter on the row) while the list is the page. */
export function useKoalaCloseListOnOpenRow(active: boolean, setOpen: (open: boolean) => void) {
  useEffect(() => {
    if (!active) return;
    const click = (event: MouseEvent) =>
      koalaCloseListOnOpenRow(event.target, () => setOpen(false));
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [active, setOpen]);
}

/** «2 chat» on an agent's row, when the person holds more than one chat of their own with it. */
export function KoalaChatCount({ botId }: { botId: string }) {
  const count = ownChats(useKoalaChatsContext()?.list.data?.chats, botId).length;
  if (count < 2) return null;
  return <span data-koala-chat-count>{plural(count, { one: "# chat", other: "# chats" })}</span>;
}

/**
 * The capsule at the top of the list: the logo's koala and the company's name. It opens the
 * account menu, which holds the companies, the settings and «Esci».
 */
export function KoalaCompanyCapsule() {
  const { t } = useLingui();
  const { organizations, activeOrganizationId } = useOrganizations();
  const capsule = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const company = organizations.find((item) => item.id === activeOrganizationId)?.name;
  const name = company ? koalaSpaceLabel(company, t`Agents`) : KOALA_PRODUCT_NAME;
  return (
    <button
      type="button"
      ref={capsule}
      data-koala-glass="capsule"
      data-koala-company
      data-koala-press
      aria-expanded={open}
      aria-label={t`Account and settings of ${name}`}
      onClick={() => {
        // The account menu hangs from its own key (SidebarFooter.tsx); the capsule opens it there,
        // says while it is open, and takes the focus back when it closes.
        const key = document.querySelector<HTMLElement>('[data-koala-menu-key="account"]');
        if (!key) return;
        key.click();
        const watch = new MutationObserver(() => {
          const now = key.getAttribute("aria-expanded") === "true";
          setOpen(now);
          if (now) return;
          watch.disconnect();
          capsule.current?.focus();
        });
        watch.observe(key, { attributes: true, attributeFilter: ["aria-expanded"] });
      }}
      className="app-no-drag"
    >
      <LogoAvatar size={28} motion={false} className="koala-mark" />
      {/* No arrow (comparison v3, point D): the capsule is touched all the same, and the name
          keeps the room. */}
      <span data-koala-name dir="auto">
        {name}
      </span>
    </button>
  );
}

/**
 * The top of an agent's menu (press and hold on a phone, right click on a wide screen; second
 * look, sheet 44): on a phone a look at the agent (its koala, its name, the last thing it said)
 * while the rest of the page blurs; then «New chat» and «All chats» with their number.
 */
export function KoalaAgentMenuTop({
  bot,
}: {
  bot: Pick<Bot, "id" | "name" | "color" | "avatarSet" | "koalaAppearance" | "preview">;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const chatTitle = useKoalaChatTitle();
  const agent = state?.list.data?.agents.find((entry) => entry.id === bot.id);
  // «All chats» counts only the person's own; the others are listed in their own groups.
  const { own, shared, supervised, count } = koalaAgentChats(state?.list.data?.chats, bot.id);
  const any = own.length + shared.length + supervised.length;
  const choice = (chat: KoalaChatSummary) =>
    state ? (
      <ContextMenuItem
        key={chat.threadId}
        data-koala-chat-choice={chat.threadId}
        aria-current={state.threadId === chat.threadId ? "page" : undefined}
        onClick={() => state.select(chat)}
      >
        <span className="min-w-0 flex-1 truncate">
          {chatTitle(chat)}
          <KoalaChatOwner chat={chat} />
        </span>
        {state.threadId === chat.threadId ? (
          <Check aria-hidden="true" data-koala-menu-tick />
        ) : chat.unread ? (
          <span role="img" aria-label={t`Unread`} data-koala-unread-dot />
        ) : null}
      </ContextMenuItem>
    ) : null;
  return (
    <>
      {createPortal(<div data-koala-peek-veil aria-hidden="true" />, document.body)}
      <div data-koala-peek aria-hidden="true">
        <div data-koala-peek-who>
          <BotAvatar
            avatarSet={bot.avatarSet}
            koalaAppearance={bot.koalaAppearance}
            color={bot.color}
            identity={bot.id}
            size={36}
          />
          <span dir="auto">{bot.name}</span>
        </div>
        {bot.preview ? (
          <p data-koala-peek-line dir="auto">
            <span>{bot.preview}</span>
          </p>
        ) : null}
      </div>
      {state && agent?.canCreate ? (
        <ContextMenuItem
          data-koala-menu-action="new-chat"
          onClick={() => void state.create(bot.id)}
        >
          <Plus aria-hidden="true" />
          {t`New chat`}
        </ContextMenuItem>
      ) : null}
      {state && any ? (
        <ContextMenuSub>
          <ContextMenuSubTrigger data-koala-menu-action="all-chats">
            <MessageCircle aria-hidden="true" />
            <span className="flex-1">{t`All chats`}</span>
            {count ? <span data-koala-menu-value>{count}</span> : null}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent data-koala-glass-menu="chats">
            {own.map(choice)}
            {shared.length ? (
              <ContextMenuGroup>
                <ContextMenuLabel>{t`Shared with me`}</ContextMenuLabel>
                {shared.map(choice)}
              </ContextMenuGroup>
            ) : null}
            {supervised.length ? (
              <ContextMenuGroup data-koala-chats-supervised="">
                <ContextMenuLabel>{t`Under supervision`}</ContextMenuLabel>
                {supervised.map(choice)}
              </ContextMenuGroup>
            ) : null}
          </ContextMenuSubContent>
        </ContextMenuSub>
      ) : null}
    </>
  );
}

/** «More»: what an agent's menu holds beyond its chats, its unread mark and its panel. */
export function KoalaMenuMore({ children }: { children: ReactNode }) {
  const { t } = useLingui();
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger data-koala-menu-action="more">
        <MoreHorizontal aria-hidden="true" />
        {t`More`}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent data-koala-glass-menu="more">{children}</ContextMenuSubContent>
    </ContextMenuSub>
  );
}

/**
 * The visible key that opens an agent's menu, for who cannot press and hold or right click: it
 * shows when the row is pointed at or the key has the keyboard's focus. It opens the same menu,
 * at the key.
 */
export function KoalaRowMenuKey({ name }: { name: string }) {
  const { t } = useLingui();
  return (
    <button
      type="button"
      data-koala-row-key
      aria-label={t`Actions for ${name}`}
      aria-haspopup="menu"
      onClick={(event) => {
        const row =
          event.currentTarget.parentElement?.querySelector<HTMLElement>("[data-koala-row]");
        const box = event.currentTarget.getBoundingClientRect();
        row?.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: box.left + box.width / 2,
            clientY: box.bottom,
          }),
        );
      }}
    >
      <MoreHorizontal aria-hidden="true" />
    </button>
  );
}
