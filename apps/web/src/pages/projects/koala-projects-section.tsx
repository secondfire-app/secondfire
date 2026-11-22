import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaChatSummary, KoalaProjectChatDto, KoalaProjectDto } from "@rakazo/contracts";
import { cn, useSidebar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ChevronUp, Folder, Pencil, Pin, Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";
import { useKoalaChatRowActions } from "../shell/koala-chat-actions";
import { useKoalaChatsContext } from "../shell/koala-chats-data";
import { KoalaSectionFailed, koalaReadFailed, koalaSidebarRead } from "../shell/koala-sidebar-read";
import { KoalaRowActions } from "../shell/sidebar/koala-row-actions";
import { useKoalaProjectActions } from "./koala-project-actions";
import { KoalaChatRenameDialog, KoalaNewProjectDialog } from "./koala-project-dialogs";
import { koalaChatTime, koalaDueText } from "./koala-project-format";
import { useKoalaMoveToProject } from "./koala-project-move";
import { KoalaStagePill, useKoalaDueWords } from "./koala-project-stage";

/** How many chats an open project shows before «Mostra altre N». */
export const KOALA_PROJECT_CHATS_SHOWN = 5;

export type KoalaProjectsNav = {
  openProject: (practiceId: string) => void;
  openNewChat: (practiceId: string) => void;
  openChat: (chat: KoalaProjectChatDto) => void;
  openArchive: () => void;
  openMemory: (folder: string) => void;
  /** The accountant's chat of a project with a client (chat di pratica). */
  openAccountant: (practiceId: string) => void;
};

/**
 * Koala fork, progetti (21/11/2026), bozze 1, 2 e 7 di Leonardo: the «Progetti» section of the
 * sidebar, in place of «Pratiche», above the agents and the teams. A project's chats open in place
 * with the «N chat» key; a long press or the «…» key opens its actions.
 */
export function KoalaProjectsSection({ nav }: { nav: KoalaProjectsNav }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const { state, isMobile } = useSidebar();
  const mini = state === "collapsed" && !isMobile;
  // Koala fork, barra dell'owner (22/11/2026): a read that failed asks again by itself.
  const list = useQuery(
    queries.practices.projects.queryOptions({ input: {}, ...koalaSidebarRead }),
  );
  const [creating, setCreating] = useState(false);
  const projects = list.data?.projects ?? [];
  // A read that failed says so under the heading: the section was missing in silence.
  if (koalaReadFailed(list) && !mini)
    return (
      <KoalaSectionFailed
        section="projects"
        title={t`Projects`}
        text={t`Could not load the projects.`}
        busy={list.isFetching}
        onRetry={() => void list.refetch()}
      />
    );
  if (!list.data || (!projects.length && !list.data.canCreate)) return null;
  if (mini)
    return (
      <div className="mb-1.5 flex flex-col items-center gap-1" data-koala-projects="mini">
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            title={project.title}
            aria-label={project.title}
            onClick={() => nav.openProject(project.id)}
            className="grid size-12 place-items-center rounded-xl hover:bg-sidebar-accent"
          >
            <Folder size={18} strokeWidth={1.7} aria-hidden="true" />
          </button>
        ))}
      </div>
    );
  return (
    <section data-koala-projects="" aria-label={t`Projects`} className="mb-2 flex flex-col">
      <div className="flex items-center justify-between pt-3 pb-0.5">
        <h2 className="px-2.5 py-1 font-medium text-label text-muted-foreground">
          <Trans>Projects</Trans>
        </h2>
        {list.data.canCreate ? (
          <button
            type="button"
            aria-label={t`New project`}
            onClick={() => setCreating(true)}
            className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
          >
            <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {/* Koala fork, rifinitura della barra: archived and deleted projects are in «Archivio», at
          the bottom of the sidebar; an empty section says so in one light line. */}
      {projects.length ? (
        <ul className="flex flex-col">
          {projects.map((project) => (
            <li key={project.id}>
              <KoalaProjectRow project={project} nav={nav} />
            </li>
          ))}
        </ul>
      ) : (
        <p data-koala-projects-empty="" className="px-2.5 pb-1 text-body-sm text-muted-foreground">
          <Trans>No projects</Trans>
        </p>
      )}
      {creating ? (
        <KoalaNewProjectDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            nav.openProject(id);
          }}
        />
      ) : null}
    </section>
  );
}

function KoalaProjectRow({ project, nav }: { project: KoalaProjectDto; nav: KoalaProjectsNav }) {
  const { t, i18n } = useLingui();
  const words = useKoalaDueWords();
  const [open, setOpen] = useState(false);
  const actions = useKoalaProjectActions(project);
  const due = koalaDueText(project, new Date(), i18n.locale, words);
  const count = project.chats.length;
  const name = project.title;
  const line = (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate font-semibold text-foreground">{project.title}</span>
        <KoalaStagePill stage={project.stage} />
        {project.pinned ? (
          <Pin
            size={14}
            strokeWidth={1.7}
            aria-label={t`Pinned`}
            className="shrink-0 text-muted-foreground"
          />
        ) : null}
      </span>
      <span
        className={cn("truncate text-body-sm text-muted-foreground", count ? "pe-[108px]" : "")}
      >
        {project.clientName}
        {project.clientName && due ? ", " : null}
        {due ? (
          <span className={due.tone === "late" ? "text-destructive" : undefined}>{due.text}</span>
        ) : null}
      </span>
    </span>
  );
  return (
    <div data-koala-project={project.id}>
      <KoalaRowActions
        label={t`Actions for ${name}`}
        groups={actions.groups}
        leading={actions.leading}
        trailing={actions.trailing}
        moreButton
        preview={
          <span className="flex items-center gap-3">
            <ProjectTile />
            {line}
          </span>
        }
        className="rounded-xl [@media(hover:hover)]:hover:bg-sidebar-accent"
      >
        <div className="relative flex min-h-16 items-center gap-3 px-1.5 py-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            onClick={() => nav.openProject(project.id)}
          >
            <ProjectTile />
            {line}
          </button>
          {/* Koala fork, rifinitura: «N chat» sits on the second line, as in drafts 2 and 9, so
              the project's name keeps the whole first line. */}
          {count ? (
            <button
              type="button"
              data-koala-project-chats-key=""
              aria-expanded={open}
              aria-label={open ? t`Hide the chats of ${name}` : t`Show the chats of ${name}`}
              onClick={() => setOpen((value) => !value)}
              className={cn(
                "absolute end-1.5 bottom-2 flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 font-semibold text-body-sm before:absolute before:-inset-x-1.5 before:-inset-y-2 before:content-['']",
                open ? "bg-foreground text-background" : "bg-muted text-muted-foreground",
              )}
            >
              <Trans>{count} chat</Trans>
              {open ? (
                <ChevronUp size={14} aria-hidden="true" />
              ) : (
                <ChevronDown size={14} aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      </KoalaRowActions>
      {open ? <ProjectChats project={project} nav={nav} /> : null}
      {actions.dialogs}
    </div>
  );
}

function ProjectTile() {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
      <Folder size={18} strokeWidth={1.7} aria-hidden="true" />
    </span>
  );
}

function ProjectChats({ project, nav }: { project: KoalaProjectDto; nav: KoalaProjectsNav }) {
  const { t } = useLingui();
  const [all, setAll] = useState(false);
  const shown = all ? project.chats : project.chats.slice(0, KOALA_PROJECT_CHATS_SHOWN);
  const more = project.chats.length - shown.length;
  return (
    <ul className="ms-[64px] me-2.5 flex flex-col" aria-label={t`Chats of ${project.title}`}>
      <li>
        <button
          type="button"
          onClick={() => nav.openProject(project.id)}
          className="flex min-h-11 w-full items-center gap-2 border-border border-b py-2 text-left font-semibold"
        >
          <span className="flex-1">
            <Trans>Project page</Trans>
          </span>
          {/* Koala fork, rifinitura: the number of files is always there, as in draft 1. */}
          <span data-koala-project-files="" className="text-body-sm text-muted-foreground">
            {plural(project.fileCount, { one: "# file", other: "# files" })}
          </span>
          <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
        </button>
      </li>
      {shown.map((chat) => (
        <li key={chat.threadId}>
          <ProjectChatRow chat={chat} nav={nav} />
        </li>
      ))}
      {more > 0 ? (
        <li>
          <button
            type="button"
            onClick={() => setAll(true)}
            className="flex min-h-11 w-full items-center text-left text-body-sm text-muted-foreground"
          >
            <Trans>Show {more} more</Trans>
          </button>
        </li>
      ) : null}
      {project.canManage && project.status === "open" ? (
        <li>
          <button
            type="button"
            onClick={() => nav.openNewChat(project.id)}
            className="flex min-h-11 w-full items-center gap-3 text-left text-muted-foreground"
          >
            <Plus size={18} strokeWidth={1.7} aria-hidden="true" />
            <Trans>New chat in the project</Trans>
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/**
 * A chat inside a project. Koala fork, rifinitura della barra: when the chat is in the person's
 * list of chats, it has the whole menu of a chat in the sidebar (Fissa, Rinomina, Condividi,
 * Sposta in un progetto, Esporta, Archivia, Elimina) and the number of its unread messages.
 */
function ProjectChatRow({ chat, nav }: { chat: KoalaProjectChatDto; nav: KoalaProjectsNav }) {
  const summary = useKoalaChatsContext()?.list.data?.chats.find(
    (entry) => entry.threadId === chat.threadId,
  );
  return summary ? (
    <ProjectChatRowFull chat={chat} summary={summary} nav={nav} />
  ) : (
    <ProjectChatRowSimple chat={chat} nav={nav} />
  );
}

function ProjectChatRowFull({
  chat,
  summary,
  nav,
}: {
  chat: KoalaProjectChatDto;
  summary: KoalaChatSummary;
  nav: KoalaProjectsNav;
}) {
  const { t, i18n } = useLingui();
  const [searchParams] = useSearchParams();
  const move = useKoalaMoveToProject(chat.threadId);
  const actions = useKoalaChatRowActions(summary, { move });
  const active = searchParams.get("chat") === chat.threadId;
  const title = chat.title || t`Chat`;
  const time = koalaChatTime(chat.updatedAt, new Date(), i18n.locale, { yesterday: t`yesterday` });
  const count = summary.unreadCount ?? 0;
  const row = (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className={cn("min-w-0 flex-1 truncate", summary.unread && "font-semibold")}>
        {title}
      </span>
      {summary.unread && count > 0 ? (
        <span data-koala-chat-item-count="">
          <span aria-hidden="true">{count > 98 ? "99+" : count}</span>
          <span className="sr-only">{t`${count} unread`}</span>
        </span>
      ) : summary.unread ? (
        <span
          role="img"
          aria-label={t`Unread`}
          className="size-2.5 shrink-0 rounded-full bg-foreground"
        />
      ) : null}
      <span className="shrink-0 text-body-sm text-muted-foreground">{time}</span>
    </span>
  );
  return (
    <>
      <KoalaRowActions
        label={t`Actions for ${title}`}
        groups={actions.groups}
        leading={actions.leading}
        trailing={actions.trailing}
        preview={row}
        moreButton
        className={cn("border-border border-b", active && "rounded-lg bg-sidebar-accent")}
      >
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={() => nav.openChat(chat)}
          className="flex min-h-11 w-full items-center py-2 text-left"
        >
          {row}
        </button>
      </KoalaRowActions>
      {actions.dialogs}
    </>
  );
}

/** A chat of the project not in the person's list (shared by the project only). */
function ProjectChatRowSimple({ chat, nav }: { chat: KoalaProjectChatDto; nav: KoalaProjectsNav }) {
  const { t, i18n } = useLingui();
  const [searchParams] = useSearchParams();
  const [renaming, setRenaming] = useState(false);
  const move = useKoalaMoveToProject(chat.threadId);
  const active = searchParams.get("chat") === chat.threadId;
  const title = chat.title || t`Chat`;
  const time = koalaChatTime(chat.updatedAt, new Date(), i18n.locale, { yesterday: t`yesterday` });
  const rename = {
    id: "rename",
    label: t`Rename`,
    icon: <Pencil size={18} strokeWidth={1.7} aria-hidden="true" />,
    onSelect: () => setRenaming(true),
  };
  const row = (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className={cn("min-w-0 flex-1 truncate", chat.unread && "font-semibold")}>{title}</span>
      {chat.unread ? (
        <span
          role="img"
          aria-label={t`Unread`}
          className="size-2.5 shrink-0 rounded-full bg-foreground"
        />
      ) : null}
      <span className="shrink-0 text-body-sm text-muted-foreground">{time}</span>
    </span>
  );
  return (
    <>
      <KoalaRowActions
        label={t`Actions for ${title}`}
        groups={[[rename, ...(move ? [move] : [])]]}
        preview={row}
        moreButton
        className={cn("border-border border-b", active && "rounded-lg bg-sidebar-accent")}
      >
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={() => nav.openChat(chat)}
          className="flex min-h-11 w-full items-center py-2 text-left"
        >
          {row}
        </button>
      </KoalaRowActions>
      {renaming ? (
        <KoalaChatRenameDialog
          threadId={chat.threadId}
          title={chat.title}
          onClose={() => setRenaming(false)}
        />
      ) : null}
    </>
  );
}
