import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, KoalaProjectDto, KoalaProjectFileDto } from "@rakazo/contracts";
import { BotAvatar, GroupAvatar, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  File,
  Folder,
  Library,
  MessagesSquare,
  Plus,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { authClient } from "../../lib/auth/auth";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { KoalaActionsButton } from "../shell/sidebar/koala-row-actions";
import { useKoalaProjectActions } from "./koala-project-actions";
import { KoalaProjectPeopleDialog } from "./koala-project-dialogs";
import {
  koalaChatTime,
  koalaDaysUntil,
  koalaLongDay,
  koalaSortAgents,
} from "./koala-project-format";
import { KoalaStageSegments } from "./koala-project-stage";
import type { KoalaProjectsNav } from "./koala-projects-section";

/** How many files the page lists before «Tutti i N file». */
const FILES_SHOWN = 3;

/**
 * Koala fork, progetti (21/11/2026), bozze 3 e 9 di Leonardo: the project's page. On the phone one
 * column: stage, due date, who works on it, chats, files, memory folder. On the computer two:
 * chats, files and memory on the left, due date and people on the right.
 */
export function KoalaProjectPage({
  practiceId,
  nav,
  onBack,
}: {
  practiceId: string;
  nav: KoalaProjectsNav;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const page = useQuery(queries.practices.project.queryOptions({ input: { practiceId } }));
  if (page.isError)
    return (
      <PageFrame onBack={onBack} title="">
        <p role="alert" className="px-4 py-8 text-muted-foreground">
          {t`This project is not available.`}
        </p>
      </PageFrame>
    );
  if (!page.data)
    return (
      <PageFrame onBack={onBack} title="">
        <p className="px-4 py-8 text-muted-foreground">
          <Trans>Loading…</Trans>
        </p>
      </PageFrame>
    );
  return (
    <ProjectBody
      project={page.data.project}
      files={page.data.files}
      memory={page.data.memory}
      nav={nav}
      onBack={onBack}
    />
  );
}

function PageFrame({
  onBack,
  title,
  actions,
  children,
}: {
  onBack: () => void;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <section data-koala-project-page="" className="min-h-0 flex-1 overflow-auto bg-muted/50">
      <header className="sticky top-0 z-10 grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-4 pt-3 pb-2">
        <button
          type="button"
          aria-label={t`Back`}
          onClick={onBack}
          className="grid size-11 place-items-center rounded-full bg-background shadow-sm"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        {title ? (
          <span className="mx-auto flex min-w-0 max-w-full items-center gap-2 rounded-full bg-background px-4 py-2.5 font-semibold shadow-sm">
            <Folder size={18} strokeWidth={1.7} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{title}</span>
          </span>
        ) : (
          <span />
        )}
        {actions ?? <span />}
      </header>
      {children}
    </section>
  );
}

function Card({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      {label ? <h2 className="px-3 text-label text-muted-foreground">{label}</h2> : null}
      <div className="overflow-hidden rounded-2xl bg-background">{children}</div>
    </section>
  );
}

/**
 * The role beside an agent's name («Coordinatore»), as the draft shows. Agents get their role
 * with the «nome e ruolo» work (`koalaRole`); until then the place stays empty.
 */
function KoalaAgentRole({ bot }: { bot: { id: string; koalaRole?: string } | undefined }) {
  const role = bot?.koalaRole?.trim();
  return role ? (
    <span data-koala-agent-role="" className="min-w-0 shrink truncate text-muted-foreground">
      {role}
    </span>
  ) : null;
}

function Row({
  children,
  onClick,
  last,
}: {
  children: ReactNode;
  onClick?: () => void;
  last?: boolean;
}) {
  const className = `flex min-h-14 w-full items-center gap-3 px-4 text-left ${last ? "" : "border-border border-b"}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={className}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );
}

function ProjectBody({
  project,
  files,
  memory,
  nav,
  onBack,
}: {
  project: KoalaProjectDto;
  files: KoalaProjectFileDto[];
  memory: { folder: string; sheets: number | null; updatedAt: string | null };
  nav: KoalaProjectsNav;
  onBack: () => void;
}) {
  const { t, i18n } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const actions = useKoalaProjectActions(project, { onDeleted: onBack });
  const [people, setPeople] = useState(false);
  const [allFiles, setAllFiles] = useState(false);
  const update = (input: { stage?: KoalaProjectDto["stage"]; dueDate?: string | null }) =>
    void rpc.practices
      .update({ practiceId: project.id, ...input })
      .then(() => client.invalidateQueries({ queryKey: queries.practices.key() }))
      .catch(() => toast.error(t`Could not update the project.`));
  const name = project.title;
  const due = <DueCard project={project} onChange={(dueDate) => update({ dueDate })} />;
  const who = <PeopleCard project={project} onAdd={() => setPeople(true)} />;
  const shownFiles = allFiles ? files : files.slice(0, FILES_SHOWN);
  const time = (iso: string) =>
    koalaChatTime(iso, new Date(), i18n.locale, { yesterday: t`yesterday` });
  return (
    <PageFrame
      onBack={onBack}
      title={project.title}
      actions={<KoalaActionsButton label={t`Actions for ${name}`} groups={actions.groups} />}
    >
      <div className="mx-auto w-full max-w-5xl px-4 pb-12">
        <h1 className="mt-4 break-words font-bold text-[32px] leading-tight">{project.title}</h1>
        {project.clientName ? (
          <p className="mt-1 flex items-center gap-2 text-muted-foreground">
            <Building2 size={16} strokeWidth={1.7} aria-hidden="true" />
            <span className="min-w-0 truncate">{project.clientName}</span>
          </p>
        ) : null}
        <div className="mt-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          <div className="flex min-w-0 flex-col gap-6">
            <KoalaStageSegments
              stage={project.stage}
              disabled={!project.canManage}
              onChange={(stage) => update({ stage })}
            />
            <div className="flex flex-col gap-6 lg:hidden">
              {due}
              {who}
            </div>
            <Card label={t`Chats`}>
              {project.chats.map((chat) => (
                <Row key={chat.threadId} onClick={() => nav.openChat(chat)}>
                  <span className={`min-w-0 flex-1 truncate ${chat.unread ? "font-semibold" : ""}`}>
                    {chat.title || t`Chat`}
                  </span>
                  {chat.unread ? (
                    <span
                      role="img"
                      aria-label={t`Unread`}
                      className="size-2.5 rounded-full bg-foreground"
                    />
                  ) : null}
                  <span className="text-muted-foreground">{time(chat.updatedAt)}</span>
                </Row>
              ))}
              {project.clientId ? (
                <Row onClick={() => nav.openAccountant(project.id)}>
                  <MessagesSquare
                    size={20}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="text-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    <Trans>Chat with the accountant</Trans>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
                </Row>
              ) : null}
              {project.canManage && project.status === "open" ? (
                <Row last onClick={() => nav.openNewChat(project.id)}>
                  <Plus
                    size={20}
                    strokeWidth={1.7}
                    aria-hidden="true"
                    className="text-muted-foreground"
                  />
                  <span className="text-muted-foreground">
                    <Trans>New chat in the project</Trans>
                  </span>
                </Row>
              ) : null}
            </Card>
            <Card label={t`Files`}>
              {files.length ? null : (
                <Row last>
                  <span className="text-muted-foreground">
                    <Trans>No files yet.</Trans>
                  </span>
                </Row>
              )}
              {shownFiles.map((file, index) => (
                <Row
                  key={`${file.kind}:${file.id}`}
                  last={index === shownFiles.length - 1 && allFiles}
                >
                  <File
                    size={20}
                    strokeWidth={1.6}
                    aria-hidden="true"
                    className="shrink-0 text-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {[file.by, time(file.at)].filter(Boolean).join(", ")}
                  </span>
                </Row>
              ))}
              {files.length > FILES_SHOWN && !allFiles ? (
                <Row last onClick={() => setAllFiles(true)}>
                  <span className="text-muted-foreground">
                    <Trans>All {files.length} files</Trans>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
                </Row>
              ) : null}
            </Card>
            <Card>
              <Row last onClick={() => nav.openMemory(memory.folder)}>
                <Library
                  size={20}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="text-muted-foreground"
                />
                <span className="min-w-0 flex-1">
                  <Trans>Memory folder</Trans>
                  <span className="block truncate text-body-sm text-muted-foreground">
                    {memory.folder}/
                  </span>
                </span>
                {memory.updatedAt ? (
                  <span className="text-muted-foreground">{time(memory.updatedAt)}</span>
                ) : null}
                <ChevronRight size={16} aria-hidden="true" className="text-muted-foreground" />
              </Row>
            </Card>
          </div>
          <aside className="hidden flex-col gap-6 lg:flex">
            {due}
            {who}
          </aside>
        </div>
      </div>
      {people ? (
        <KoalaProjectPeopleDialog project={project} onClose={() => setPeople(false)} />
      ) : null}
      {actions.dialogs}
    </PageFrame>
  );
}

function DueCard({
  project,
  onChange,
}: {
  project: KoalaProjectDto;
  onChange: (dueDate: string | null) => void;
}) {
  const { t, i18n } = useLingui();
  const days = project.dueDate ? koalaDaysUntil(project.dueDate, new Date()) : null;
  const when =
    days === null
      ? null
      : days === 0
        ? t`today`
        : days === 1
          ? t`tomorrow`
          : days > 1
            ? t`in ${days} days`
            : t`${-days} days ago`;
  return (
    <Card>
      {/* The whole row opens the date picker (bozza 3 shows only the date): an invisible native
          input over it, so the phone's own picker opens. */}
      <div className="relative flex min-h-14 items-start gap-3 px-4 py-3">
        <Calendar size={20} strokeWidth={1.6} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span className="flex-1">
          <Trans>Due date</Trans>
        </span>
        <div className="flex flex-col items-end text-right">
          <span
            className={
              days !== null && days <= 0 && project.stage !== "done"
                ? "text-destructive"
                : "text-muted-foreground"
            }
          >
            {project.dueDate
              ? koalaLongDay(project.dueDate, i18n.locale)
              : t({ message: "None", context: "Koala due date" })}
          </span>
          {when ? <span className="text-body-sm text-muted-foreground">{when}</span> : null}
          {project.canManage ? (
            <input
              type="date"
              aria-label={t`Change the due date`}
              value={project.dueDate ?? ""}
              onChange={(event) => onChange(event.target.value || null)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function PeopleCard({ project, onAdd }: { project: KoalaProjectDto; onAdd: () => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const bots = useQuery(queries.bots.list.queryOptions());
  const teams = useQuery(queries.koalaTeams.list.queryOptions());
  const byId = new Map((bots.data ?? []).map((bot: Bot) => [bot.id, bot]));
  const myId = authClient.useSession().data?.user.id;
  const roleOf = (member: KoalaProjectDto["members"][number]) =>
    member.userId === project.createdByUserId
      ? t`Project owner`
      : member.role === "consultant"
        ? t`Consultant`
        : member.role === "guest"
          ? t`Guest, reads`
          : t`Works on it`;
  const face = (agent: KoalaProjectDto["agents"][number]) => {
    if (agent.kind === "agent") {
      const bot = byId.get(agent.id);
      return bot ? (
        <BotAvatar
          color={bot.color}
          koalaAppearance={bot.koalaAppearance}
          avatarSet={bot.avatarSet}
          identity={bot.id}
          size={28}
        />
      ) : (
        <span className="size-7" />
      );
    }
    const team = teams.data?.teams.find((row) => row.id === agent.id);
    return (
      <GroupAvatar
        size={28}
        members={(team?.members ?? []).flatMap((member) => {
          const bot = byId.get(member.id);
          return bot
            ? [
                {
                  botId: bot.id,
                  name: bot.name,
                  color: bot.color,
                  koalaAppearance: bot.koalaAppearance,
                },
              ]
            : [];
        })}
      />
    );
  };
  const rows = [
    ...koalaSortAgents(project.agents).map((agent) => (
      <Row key={`${agent.kind}:${agent.id}`}>
        {face(agent)}
        <span className="min-w-0 truncate">{agent.name}</span>
        {agent.kind === "agent" ? <KoalaAgentRole bot={byId.get(agent.id)} /> : null}
        {agent.kind === "team" ? (
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-semibold text-label text-muted-foreground">
            {t({ message: "Team", context: "Koala project tag" })}
          </span>
        ) : null}
        <ChevronRight size={16} aria-hidden="true" className="ms-auto text-muted-foreground" />
      </Row>
    )),
    ...project.members.map((member) => (
      <Row key={member.userId}>
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted font-semibold text-label">
          {member.name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <span className="min-w-0 truncate">{member.userId === myId ? t`You` : member.name}</span>
        <span className="ms-auto shrink-0 text-muted-foreground">{roleOf(member)}</span>
      </Row>
    )),
  ];
  return (
    <Card label={t`Who works on it`}>
      {rows}
      {project.canManage ? (
        <Row last onClick={onAdd}>
          <Plus size={20} strokeWidth={1.7} aria-hidden="true" className="text-muted-foreground" />
          <span className="text-muted-foreground">
            <Trans>Add people or agents</Trans>
          </span>
        </Row>
      ) : null}
    </Card>
  );
}
