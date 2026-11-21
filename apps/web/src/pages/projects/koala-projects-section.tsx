import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaProjectChatDto, KoalaProjectDto } from "@rakazo/contracts";
import { cn, useSidebar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ChevronUp, Folder, Pencil, Pin, Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";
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
  const list = useQuery(queries.practices.projects.queryOptions({ input: {} }));
  const [creating, setCreating] = useState(false);
  const projects = list.data?.projects ?? [];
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
      <div className="flex items-center justify-between px-2.5 pt-3 pb-0.5">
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
      <ul className="flex flex-col">
        {projects.map((project) => (
          <li key={project.id}>
            <KoalaProjectRow project={project} nav={nav} />
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={nav.openArchive}
        className="mx-2.5 mt-1 flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-body-sm text-muted-foreground hover:bg-sidebar-accent"
      >
        <Trans>Archived and recently deleted</Trans>
        <ChevronRight size={14} aria-hidden="true" className="ms-auto" />
      </button>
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
      <span className="truncate text-body-sm text-muted-foreground">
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
        className="mx-2.5 rounded-xl [@media(hover:hover)]:hover:bg-sidebar-accent"
      >
        <div className="flex min-h-16 items-center gap-3 px-1.5 py-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            onClick={() => nav.openProject(project.id)}
          >
            <ProjectTile />
            {line}
          </button>
          {count ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? t`Hide the chats of ${name}` : t`Show the chats of ${name}`}
              onClick={() => setOpen((value) => !value)}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-1 self-end rounded-full px-3 font-semibold text-body-sm",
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
          {project.fileCount ? (
            <span className="text-body-sm text-muted-foreground">
              <Trans>{project.fileCount} files</Trans>
            </span>
          ) : null}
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

/** A chat inside a project; its menu gains «Sposta in un progetto». */
function ProjectChatRow({ chat, nav }: { chat: KoalaProjectChatDto; nav: KoalaProjectsNav }) {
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
