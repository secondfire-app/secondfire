/**
 * Koala: the list of agents as the second look draws it (17/11/2026, sheet 40). On a phone it is
 * a whole page: a row per agent with its koala, its name, its last sentence and the time; a tap
 * opens the last chat with that agent; «2 chat» says there are more. The original's roster and
 * header call these with one line each.
 */

import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { ChevronDown } from "lucide-react";
import { useOrganizations } from "../../lib/organizations";
import { useMedia } from "../../lib/pages";
import { useKoalaChatsContext } from "./koala-chats-data";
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
