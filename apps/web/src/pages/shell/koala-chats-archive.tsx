/**
 * Koala fork, rifinitura della barra (21/11/2026), decision of the direction: archived and deleted
 * things are one place, «Archivio». A single row at the bottom of the sidebar opens a page with
 * the chats and the projects, archived and recently deleted, each with its restore. This file holds
 * the row and the chats' part of the page; the projects' part is koala-projects-archive.tsx.
 */
import { useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary, KoalaDeletedChat } from "@rakazo/contracts";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Archive, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useContext, useState } from "react";
import { FALLBACK_BOT_COLOR } from "./chat/chat-shared";
import { KoalaChatPlacesContext, useKoalaChatPlace } from "./koala-chat-actions";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaChatTitle } from "./koala-chats-ui";

const DAY = 24 * 60 * 60 * 1000;

/** The chats this person deleted (or opened and someone deleted), still restorable. */
export function useKoalaDeletedChats() {
  const state = useKoalaChatsContext();
  return useQuery({
    queryKey: ["koala-chats-deleted", state?.list.dataUpdatedAt ?? 0],
    queryFn: () => state!.rpc.koalaChats.deleted({}),
    enabled: Boolean(state),
    staleTime: 0,
  });
}

/** «Archivio» at the bottom of the sidebar. */
export function KoalaArchiveRow({ onOpen }: { onOpen: () => void }) {
  const { t } = useLingui();
  return (
    <button type="button" data-koala-archive-row="" onClick={onOpen}>
      <Archive aria-hidden="true" />
      <span>{t({ message: "Archive", context: "place" })}</span>
      <ChevronRight aria-hidden="true" data-koala-archive-row-arrow="" />
    </button>
  );
}

/** One row of the archive page: the agent's koala, the title, a line under it, the action. */
function ArchiveRow({
  botId,
  title,
  line,
  action,
}: {
  botId: string;
  title: string;
  line: string;
  action: ReactNode;
}) {
  const { bots } = useContext(KoalaChatPlacesContext);
  const bot = bots.find((entry) => entry.id === botId);
  return (
    <li data-koala-archive-item="" className="flex min-h-16 items-center gap-3 px-4">
      <BotAvatar
        avatarSet={bot?.avatarSet}
        koalaAppearance={bot?.koalaAppearance}
        color={bot?.color ?? FALLBACK_BOT_COLOR}
        identity={botId}
        size={36}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold" dir="auto">
          {title}
        </span>
        <span className="block truncate text-body-sm text-muted-foreground" dir="auto">
          {line}
        </span>
      </span>
      {action}
    </li>
  );
}

/** The chats' part of «Archivio»: archived chats, then recently deleted ones. */
export function KoalaChatsArchiveSections() {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const place = useKoalaChatPlace();
  const chatTitle = useKoalaChatTitle();
  const deleted = useKoalaDeletedChats();
  const { bots } = useContext(KoalaChatPlacesContext);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  const fail = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const who = (chat: { botId: string; team?: { name: string } | null }) =>
    chat.team?.name ?? bots.find((bot) => bot.id === chat.botId)?.name ?? "";
  const archived = (state.list.data?.chats ?? []).filter((chat) => chat.archived);
  const gone = deleted.data?.chats ?? [];
  const restoreDeleted = (chat: KoalaDeletedChat) =>
    void state.rpc.koalaChats
      .restore({ threadId: chat.threadId })
      .then(() => state.refresh())
      .then(() => deleted.refetch())
      .catch(fail);
  const restoreArchived = (chat: KoalaChatSummary) =>
    void place(chat, { archived: false }).catch(fail);
  return (
    <>
      <section className="flex flex-col gap-2" aria-label={t`Archived chats`}>
        <h2 className="px-3 text-label text-muted-foreground">{t`Archived chats`}</h2>
        <ul data-koala-archive-list="chats" className="overflow-hidden rounded-2xl bg-background">
          {archived.map((chat) => (
            <ArchiveRow
              key={chat.threadId}
              botId={chat.botId}
              title={chatTitle(chat)}
              line={who(chat)}
              action={
                <Button variant="outline" size="sm" onClick={() => restoreArchived(chat)}>
                  {t`Restore`}
                </Button>
              }
            />
          ))}
          {!archived.length ? (
            <li className="px-4 py-4 text-muted-foreground">{t`No archived chats.`}</li>
          ) : null}
        </ul>
      </section>
      {gone.length ? (
        <section className="flex flex-col gap-2" aria-label={t`Recently deleted chats`}>
          <h2 className="px-3 text-label text-muted-foreground">{t`Recently deleted chats`}</h2>
          <ul
            data-koala-archive-list="deleted-chats"
            className="overflow-hidden rounded-2xl bg-background"
          >
            {gone.map((chat) => {
              const days = Math.max(1, Math.ceil((Date.parse(chat.purgeAt) - Date.now()) / DAY));
              const title = chatTitle({
                kind: "personal",
                title: chat.title,
                updatedAt: chat.deletedAt,
              });
              return (
                <ArchiveRow
                  key={chat.threadId}
                  botId={chat.botId}
                  title={title}
                  line={`${who(chat)}, ${t`erased in ${days} days`}`}
                  action={
                    <Button variant="outline" size="sm" onClick={() => restoreDeleted(chat)}>
                      {t`Restore`}
                    </Button>
                  }
                />
              );
            })}
          </ul>
        </section>
      ) : null}
      {error ? (
        <p role="alert" className="px-3 text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}
