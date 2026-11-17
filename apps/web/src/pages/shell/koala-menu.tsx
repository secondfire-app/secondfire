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
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  LogoAvatar,
} from "@rakazo/ui-web";
import { Check, ChevronDown, MessageCircle, MoreHorizontal, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOrganizations } from "../../lib/organizations";
import { useMedia } from "../../lib/pages";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaChatTitle } from "./koala-chats-ui";
import { KOALA_PRODUCT_NAME, koalaSpaceLabel } from "./koala-look";

/** The chats a person holds with one agent: their own and the ones shared with them. */
const conversations = (chats: KoalaChatSummary[] | undefined, botId: string) =>
  chats?.filter((chat) => chat.botId === botId && chat.kind === "personal") ?? [];

/**
 * Where a tap on an agent leads: the chat with it that was used last. With no chat of the
 * person's own on hand (the list is still loading, or there is none) the address is the agent's
 * alone, and the product opens what it always opened.
 */
export function koalaAgentPath(chats: KoalaChatSummary[] | undefined, botId: string): string {
  const last = conversations(chats, botId).reduce<KoalaChatSummary | undefined>(
    (latest, chat) => (!latest || chat.updatedAt > latest.updatedAt ? chat : latest),
    undefined,
  );
  return last ? `/app/${botId}?chat=${encodeURIComponent(last.threadId)}` : `/app/${botId}`;
}

/** What the roster asks for each row: the koala's size and the address a tap opens. */
export function useKoalaAgentRow() {
  const phone = useMedia("(max-width: 767px)");
  const chats = useKoalaChatsContext()?.list.data?.chats;
  return {
    /** 48 on a phone's full-page list; the original's sizes elsewhere. */
    avatar: (mini: boolean, compact: boolean) => (mini ? 40 : compact ? 28 : phone ? 48 : 38),
    path: (botId: string) => koalaAgentPath(chats, botId),
  };
}

/** «2 chat» on an agent's row, when the person holds more than one chat with it. */
export function KoalaChatCount({ botId }: { botId: string }) {
  const count = conversations(useKoalaChatsContext()?.list.data?.chats, botId).length;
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
  const company = organizations.find((item) => item.id === activeOrganizationId)?.name;
  const name = company ? koalaSpaceLabel(company, t`Agents`) : KOALA_PRODUCT_NAME;
  return (
    <button
      type="button"
      data-koala-glass="capsule"
      data-koala-company
      data-koala-press
      aria-haspopup="dialog"
      aria-label={t`Account and settings of ${name}`}
      onClick={() =>
        // The account menu hangs from its own key (SidebarFooter.tsx); the capsule opens it there.
        document.querySelector<HTMLElement>('[data-koala-menu-key="account"]')?.click()
      }
      className="app-no-drag"
    >
      <LogoAvatar size={28} motion={false} className="koala-mark" />
      <span data-koala-name dir="auto">
        {name}
      </span>
      <ChevronDown aria-hidden="true" />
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
  const chats = state?.list.data?.chats.filter((chat) => chat.botId === bot.id) ?? [];
  const count = chats.length;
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
      {state && count ? (
        <ContextMenuSub>
          <ContextMenuSubTrigger data-koala-menu-action="all-chats">
            <MessageCircle aria-hidden="true" />
            <span className="flex-1">{t`All chats`}</span>
            <span data-koala-menu-value>{count}</span>
          </ContextMenuSubTrigger>
          <ContextMenuSubContent data-koala-glass-menu="chats">
            {chats.map((chat) => (
              <ContextMenuItem
                key={chat.threadId}
                data-koala-chat-choice={chat.threadId}
                aria-current={state.threadId === chat.threadId ? "page" : undefined}
                onClick={() => state.select(chat)}
              >
                <span className="min-w-0 flex-1 truncate">{chatTitle(chat)}</span>
                {state.threadId === chat.threadId ? (
                  <Check aria-hidden="true" data-koala-menu-tick />
                ) : chat.unread ? (
                  <span role="img" aria-label={t`Unread`} data-koala-unread-dot />
                ) : null}
              </ContextMenuItem>
            ))}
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
