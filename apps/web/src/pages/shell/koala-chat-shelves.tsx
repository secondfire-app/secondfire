/**
 * Koala fork, chat nella barra (21/11/2026): where a chat goes after the actions of its menu.
 * - Pinned chats lead the sidebar, with whom they are.
 * - A chat moved into a section is listed in that section.
 * Archived and recently deleted chats are in «Archivio» (koala-chats-archive.tsx).
 */
import { useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary } from "@rakazo/contracts";
import { useContext } from "react";
import { KoalaChatItem, KoalaChatPlacesContext } from "./koala-chat-actions";
import { useKoalaChatsContext } from "./koala-chats-data";

const visible = (chat: KoalaChatSummary) => !chat.archived;

/** With whom a chat is, for a list that mixes agents: the team, or the agent's name. */
function useWho() {
  const { bots } = useContext(KoalaChatPlacesContext);
  return (chat: KoalaChatSummary) =>
    chat.team?.name ?? bots.find((bot) => bot.id === chat.botId)?.name ?? "";
}

export function KoalaPinnedChats() {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const who = useWho();
  const pinned = (state?.list.data?.chats ?? [])
    .filter((chat) => chat.pinnedAt && visible(chat))
    .sort((a, b) => (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? ""));
  if (!pinned.length) return null;
  return (
    <section data-koala-pinned-chats="" aria-label={t`Pinned chats`}>
      <h2>{t`Pinned chats`}</h2>
      <ul data-koala-chat-list="">
        {pinned.map((chat) => (
          <li key={chat.threadId}>
            <KoalaChatItem chat={chat} who={who(chat)} placed />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function KoalaSectionChats({ sectionId }: { sectionId: string | null | undefined }) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const who = useWho();
  if (!sectionId) return null;
  const chats = (state?.list.data?.chats ?? [])
    .filter((chat) => chat.sectionId === sectionId && visible(chat))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!chats.length) return null;
  return (
    <ul
      data-koala-chat-list=""
      data-koala-section-chats={sectionId}
      aria-label={t`Chats in this section`}
    >
      {chats.map((chat) => (
        <li key={chat.threadId}>
          <KoalaChatItem chat={chat} who={who(chat)} placed />
        </li>
      ))}
    </ul>
  );
}
