/**
 * Koala fork, chat nella barra (21/11/2026): where a chat goes after the actions of its menu.
 * - Pinned chats lead the sidebar, with whom they are.
 * - A chat moved into a section is listed in that section.
 * - «Archiviato» holds the archived chats, which come back with «Ripristina».
 * - «Eliminati di recente» holds for 30 days the chats deleted for everyone, by who opened or
 *   deleted them; then they are removed for good.
 */
import { useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary, KoalaDeletedChat } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { KoalaChatItem, KoalaChatPlacesContext, useKoalaChatPlace } from "./koala-chat-actions";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaChatTitle } from "./koala-chats-ui";
import { SidebarShelf } from "./sidebar/sidebar-shelf";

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
            <KoalaChatItem chat={chat} who={who(chat)} />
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
          <KoalaChatItem chat={chat} who={who(chat)} />
        </li>
      ))}
    </ul>
  );
}

export function KoalaArchivedChatsShelf() {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const place = useKoalaChatPlace();
  const chatTitle = useKoalaChatTitle();
  const who = useWho();
  const archived = (state?.list.data?.chats ?? []).filter((chat) => chat.archived);
  if (!archived.length) return null;
  return (
    <div data-koala-chat-shelf="archived">
      <SidebarShelf title={t`Archived chats`} count={archived.length}>
        {archived.map((chat) => (
          <div
            key={chat.threadId}
            data-koala-shelf-row=""
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate text-body text-foreground/75" dir="auto">
              {chatTitle(chat)}
              <span data-koala-chat-who="" className="ms-1.5">
                {who(chat)}
              </span>
            </span>
            <Button
              variant="ghost"
              size="xs"
              aria-label={t`Restore ${chatTitle(chat)}`}
              onClick={() => void place(chat, { archived: false })}
            >
              {t`Restore`}
            </Button>
          </div>
        ))}
      </SidebarShelf>
    </div>
  );
}

const DAY = 24 * 60 * 60 * 1000;

export function KoalaDeletedChatsShelf() {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const chatTitle = useKoalaChatTitle();
  const [error, setError] = useState<string | null>(null);
  const deleted = useQuery({
    queryKey: ["koala-chats-deleted", state?.list.dataUpdatedAt ?? 0],
    queryFn: () => state!.rpc.koalaChats.deleted({}),
    enabled: Boolean(state),
    staleTime: 0,
  });
  const chats = deleted.data?.chats ?? [];
  if (!state || !chats.length) return null;
  const restore = (chat: KoalaDeletedChat) =>
    void state.rpc.koalaChats
      .restore({ threadId: chat.threadId })
      .then(() => state.refresh())
      .then(() => deleted.refetch())
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
  return (
    <div data-koala-chat-shelf="deleted">
      <SidebarShelf title={t`Recently deleted`} count={chats.length}>
        {chats.map((chat) => {
          const days = Math.max(1, Math.ceil((Date.parse(chat.purgeAt) - Date.now()) / DAY));
          const title = chatTitle({
            kind: "personal",
            title: chat.title,
            updatedAt: chat.deletedAt,
          });
          return (
            <div
              key={chat.threadId}
              data-koala-shelf-row=""
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1" dir="auto">
                <span className="block truncate text-body text-foreground/75">{title}</span>
                <span className="block truncate text-body-sm text-muted-foreground">
                  {t`Erased in ${days} days`}
                </span>
              </span>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t`Restore ${title}`}
                onClick={() => restore(chat)}
              >
                {t`Restore`}
              </Button>
            </div>
          );
        })}
        {error ? (
          <p role="alert" className="px-2.5 text-body-sm text-destructive">
            {error}
          </p>
        ) : null}
      </SidebarShelf>
    </div>
  );
}
