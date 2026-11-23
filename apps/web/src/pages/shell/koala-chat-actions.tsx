/**
 * Koala fork, chat nella barra (21/11/2026): one chat in the sidebar and what can be done with it,
 * as the owner decided. Pressing and holding it (right click or «…» on a wide screen) offers:
 * - «Fissa in alto»: it leads its agent's list and the pinned chats at the top of the sidebar;
 * - «Rinomina», «Condividi»;
 * - «Sposta»: into a section of the sidebar («Sposta in un progetto» comes with the projects);
 * - «Esporta»: a Markdown file with names, roles, times and attachments;
 * - «Archivia»: it leaves the sidebar for «Archiviato», from where it comes back;
 * - «Elimina»: asked again with the chat's name; for everyone if the person opened it or
 *   administers the company, 30 days in «Eliminati di recente»; for anyone else only archived.
 * The menu, the slides and «…» are the sidebar's shared row actions (with «Progetti»).
 */
import { useLingui } from "@lingui/react/macro";
import type { Bot, BotSection, KoalaChatSummary } from "@rakazo/contracts";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { Archive, Download, FolderInput, Pencil, Pin, PinOff, Share, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { createContext, useContext, useState } from "react";
import { KoalaAccessDialog, useKoalaAccessMutation } from "../../components/koala-access-ui";
import {
  koalaChatMarkdown,
  koalaDownloadText,
  koalaExportFileName,
} from "../../lib/koala-chat-export";
import { useKoalaMoveToProject } from "../projects/koala-project-move";
import { FALLBACK_BOT_COLOR } from "./chat/chat-shared";
import { koalaRoleOf } from "./koala-agent-role";
import { koalaShareChatWhenOpen, useKoalaChatsContext } from "./koala-chats-data";
import { KoalaChatRename, useKoalaChatTitle } from "./koala-chats-ui";
import { useKoalaAgentRow } from "./koala-menu";
import type { KoalaRowAction } from "./sidebar/koala-row-actions";
import { KoalaRowActions } from "./sidebar/koala-row-actions";
import { formatRosterTime } from "./sidebar/sidebar-roster";

/** What the sidebar knows that a chat's actions need: the person's sections and the agents. */
export type KoalaChatPlaces = {
  sections: readonly Pick<BotSection, "id" | "name">[];
  bots: readonly Pick<
    Bot,
    "id" | "name" | "koalaRole" | "color" | "avatarSet" | "koalaAppearance"
  >[];
};
export const KoalaChatPlacesContext = createContext<KoalaChatPlaces>({ sections: [], bots: [] });

/** Pin, archive or move a chat for this person, then read the list again. */
export function useKoalaChatPlace() {
  const state = useKoalaChatsContext();
  return async (
    chat: KoalaChatSummary,
    change: { pinned?: boolean; archived?: boolean; sectionId?: string | null },
  ) => {
    if (!state) return;
    await state.rpc.koalaChats.place({ threadId: chat.threadId, ...change });
    await state.refresh();
  };
}

/** Downloads the chat as Markdown, read page by page with the person's own rights. */
export function useKoalaChatExport() {
  const { t, i18n } = useLingui();
  const state = useKoalaChatsContext();
  const places = useContext(KoalaChatPlacesContext);
  const chatTitle = useKoalaChatTitle();
  return async (chat: KoalaChatSummary) => {
    if (!state) return;
    const target = { botId: chat.botId, threadId: chat.threadId };
    const first = await state.rpc.threads.get(target);
    const messages = [...first.messages];
    for (let before = first.olderCursor, pages = 0; before !== null && pages < 200; pages += 1) {
      const page = await state.rpc.threads.messages({ ...target, before });
      messages.unshift(...page.messages);
      before = page.olderCursor;
    }
    const agentName = places.bots.find((bot) => bot.id === chat.botId)?.name ?? "";
    const title = chatTitle(chat);
    const now = new Date();
    const text = koalaChatMarkdown({
      title,
      subtitle: chat.team ? t`Chat with the team ${chat.team.name}` : t`Chat with ${agentName}`,
      exportedAt: now,
      locale: i18n.locale || "it",
      messages,
      meId: chat.owned ? chat.ownerUserId : undefined,
      agent: (botId) => ({
        name: places.bots.find((bot) => bot.id === botId)?.name ?? t`Agent`,
        role: koalaRoleOf(places.bots, botId),
      }),
      labels: {
        exported: t`Exported on`,
        attachments: t`Attachments`,
        you: chat.owned ? chat.ownerName : t`Person`,
        system: "Koala",
      },
    });
    koalaDownloadText(koalaExportFileName(title, now), text);
  };
}

/**
 * The actions of a chat, ready for a menu and for sliding: groups (Fissa / Rinomina, Condividi,
 * Sposta, Esporta / Archivia, Elimina), the slide to the right (Fissa) and to the left (Archivia,
 * Elimina). `dialogs` is drawn beside the row: Rinomina and Elimina ask in a window.
 * `extra.move` replaces «Sposta» (a project's own chats use «Sposta in un progetto» there);
 * `extra.project` adds «Sposta in un progetto» after «Sposta» (the sidebar's chats).
 */
/**
 * Koala fork, 22/11/2026: «Rinomina» was offered on a chat someone else shared with you, and the
 * server refused it (only who opened a chat renames it, and never a read-only one). Offered now
 * only to who may, as the chat's own menu already does.
 */
export function koalaChatMayRename(chat: Pick<KoalaChatSummary, "owned" | "readOnly">): boolean {
  return chat.owned && !chat.readOnly;
}

export function useKoalaChatRowActions(
  chat: KoalaChatSummary,
  extra?: { move?: KoalaRowAction; project?: KoalaRowAction },
) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const place = useKoalaChatPlace();
  const exportChat = useKoalaChatExport();
  const { sections } = useContext(KoalaChatPlacesContext);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<unknown>) => () =>
    void work().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : String(cause)),
    );
  const pin: KoalaRowAction = {
    id: "pin",
    label: chat.pinnedAt ? t`Unpin` : t`Pin to top`,
    icon: chat.pinnedAt ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />,
    onSelect: run(() => place(chat, { pinned: !chat.pinnedAt })),
  };
  const move: KoalaRowAction = extra?.move ?? {
    id: "move",
    label: t`Move`,
    icon: <FolderInput aria-hidden="true" />,
    onSelect: () => undefined,
    submenu: {
      title: t`Move`,
      items: [
        ...(chat.sectionId
          ? [
              {
                id: "move:none",
                label: t`Back under the agent`,
                icon: null,
                onSelect: run(() => place(chat, { sectionId: null })),
              },
            ]
          : []),
        ...sections
          .filter((section) => section.id !== chat.sectionId)
          .map((section) => ({
            id: `move:${section.id}`,
            label: section.name,
            icon: null,
            onSelect: run(() => place(chat, { sectionId: section.id })),
          })),
        ...(sections.length || chat.sectionId
          ? []
          : [{ id: "move:empty", label: t`No sections yet`, icon: null, disabled: true }]),
      ],
    },
  };
  const archive: KoalaRowAction = {
    id: "archive",
    label: t`Archive`,
    icon: <Archive aria-hidden="true" />,
    onSelect: run(() => place(chat, { archived: true })),
  };
  const remove: KoalaRowAction = {
    id: "delete",
    label: t`Delete`,
    icon: <Trash2 aria-hidden="true" />,
    danger: true,
    onSelect: () => setDeleting(true),
  };
  const share: KoalaRowAction[] =
    state && chat.owned
      ? [
          {
            id: "share",
            label: t`Share`,
            icon: <Share aria-hidden="true" />,
            onSelect: () => {
              if (state.threadId === chat.threadId) return state.setSheet(true);
              koalaShareChatWhenOpen(chat.threadId);
              state.select(chat);
            },
          },
        ]
      : [];
  const groups: KoalaRowAction[][] = [
    [pin],
    [
      ...(koalaChatMayRename(chat)
        ? [
            {
              id: "rename",
              label: t`Rename`,
              icon: <Pencil aria-hidden="true" />,
              onSelect: () => setRenaming(true),
            },
          ]
        : []),
      ...share,
      move,
      // «Sposta in un progetto», from the projects' own hook, where there is a project to go to.
      ...(extra?.project ? [extra.project] : []),
      {
        id: "export",
        label: t`Export`,
        icon: <Download aria-hidden="true" />,
        onSelect: run(() => exportChat(chat)),
      },
    ],
    [archive, remove],
  ];
  const dialogs = (
    <>
      {error ? (
        <p role="alert" data-koala-chat-item-error="" className="text-body-sm text-destructive">
          {error}
        </p>
      ) : null}
      {renaming ? <KoalaChatRename chat={chat} onClose={() => setRenaming(false)} /> : null}
      {deleting ? <KoalaChatDeleteDialog chat={chat} onClose={() => setDeleting(false)} /> : null}
    </>
  );
  return {
    groups,
    leading: { ...pin, label: chat.pinnedAt ? t`Unpin` : t`Pin` },
    trailing: [archive, remove],
    dialogs,
  };
}

/** «Elimina», asked again with the chat's name. */
export function KoalaChatDeleteDialog({
  chat,
  onClose,
}: {
  chat: KoalaChatSummary;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const chatTitle = useKoalaChatTitle();
  const mutation = useKoalaAccessMutation();
  const title = chatTitle(chat);
  if (!state) return null;
  return (
    <KoalaAccessDialog
      touchRows
      title={chat.canDelete ? t`Delete «${title}»?` : t`Archive «${title}»?`}
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            variant="destructive"
            data-koala-chat-delete-confirm=""
            disabled={mutation.busy}
            onClick={() =>
              void mutation.run(async () => {
                await state.rpc.koalaChats.remove({ threadId: chat.threadId });
                await state.refresh();
                onClose();
              })
            }
          >
            {chat.canDelete ? t`Delete` : t`Archive`}
          </Button>
        </>
      }
    >
      <p data-koala-chat-delete-text="" className="text-body text-muted-foreground">
        {chat.canDelete
          ? t`It cannot be undone: the chat disappears for everyone who sees it. For 30 days it stays in «Recently deleted», where you can restore it; then it is erased for good.`
          : t`You did not open this chat, so it is archived only for you and stays for the others. You find it in «Archived chats».`}
      </p>
    </KoalaAccessDialog>
  );
}

/**
 * One chat under an open row, in the pinned chats or in a section: title, unread number, time.
 * A tap opens it; pressing and holding (right click, or «…» on a wide screen) offers its actions.
 */
export function KoalaChatItem({
  chat,
  who,
  placed = false,
  lead,
}: {
  chat: KoalaChatSummary;
  who?: string;
  /** Pinned at the top or moved into a section: drawn like an agent's row, with its koala. */
  placed?: boolean;
  /** Officina (23/11/2026): a table's row has two koalas in the koala's place. */
  lead?: ReactNode;
}) {
  const { t } = useLingui();
  const state = useKoalaChatsContext();
  const chatTitle = useKoalaChatTitle();
  const { bots } = useContext(KoalaChatPlacesContext);
  const koalaSize = useKoalaAgentRow().avatar(false, false);
  const bot = bots.find((entry) => entry.id === chat.botId);
  const project = useKoalaMoveToProject(chat.threadId);
  const actions = useKoalaChatRowActions(chat, { project });
  if (!state) return null;
  const title = chatTitle(chat);
  const count = chat.unreadCount ?? 0;
  const marks = (
    <>
      {chat.pinnedAt ? (
        <Pin data-koala-chat-item-pin="" role="img" aria-label={t`Pinned chat`} />
      ) : null}
      {chat.unread && count > 0 ? (
        <span data-koala-chat-item-count="">
          <span aria-hidden="true">{count > 98 ? "99+" : count}</span>
          <span className="sr-only">{t`${count} unread`}</span>
        </span>
      ) : chat.unread ? (
        <span role="img" aria-label={t`Unread`} data-koala-unread-dot="" />
      ) : null}
    </>
  );
  const placedLine = (
    <>
      {lead ?? (
        <BotAvatar
          avatarSet={bot?.avatarSet}
          koalaAppearance={bot?.koalaAppearance}
          color={bot?.color ?? FALLBACK_BOT_COLOR}
          identity={chat.botId}
          size={koalaSize}
        />
      )}
      <span data-koala-chat-item-lines="">
        <span data-koala-chat-item-first="">
          <span data-koala-chat-item-title="" dir="auto">
            {title}
          </span>
          <span data-koala-chat-item-time="">{formatRosterTime(chat.updatedAt)}</span>
        </span>
        <span data-koala-chat-item-second="">
          <span data-koala-chat-who="" dir="auto">
            {who}
          </span>
          {marks}
        </span>
      </span>
    </>
  );
  const line = placed ? (
    placedLine
  ) : (
    <>
      <span data-koala-chat-item-title="" dir="auto">
        {title}
      </span>
      {who ? (
        <span data-koala-chat-who="" dir="auto">
          {who}
        </span>
      ) : null}
      {chat.pinnedAt ? (
        <Pin data-koala-chat-item-pin="" role="img" aria-label={t`Pinned chat`} />
      ) : null}
      {chat.unread && count > 0 ? (
        <span data-koala-chat-item-count="">
          <span aria-hidden="true">{count > 98 ? "99+" : count}</span>
          <span className="sr-only">{t`${count} unread`}</span>
        </span>
      ) : chat.unread ? (
        <span role="img" aria-label={t`Unread`} data-koala-unread-dot="" />
      ) : null}
      <span data-koala-chat-item-time="">{formatRosterTime(chat.updatedAt)}</span>
    </>
  );
  return (
    <>
      {/* The sidebar's shared row actions (with «Progetti»): press and hold or right click for
          the menu, «…» on a wide screen, slide left for Archivia and Elimina, right for Fissa. */}
      <KoalaRowActions
        label={t`Actions for ${title}`}
        groups={actions.groups}
        leading={actions.leading}
        trailing={actions.trailing}
        preview={<div data-koala-chat-item-preview="">{line}</div>}
        moreButton
      >
        <button
          type="button"
          data-koala-chat-item={chat.threadId}
          data-koala-chat-item-placed={placed ? "" : undefined}
          data-unread={chat.unread ? "" : undefined}
          aria-current={state.threadId === chat.threadId ? "page" : undefined}
          onClick={() => state.select(chat)}
        >
          {line}
        </button>
      </KoalaRowActions>
      {actions.dialogs}
    </>
  );
}
