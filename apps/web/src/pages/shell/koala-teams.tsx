import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaAgentTeamView } from "@rakazo/contracts";
import { Button, GroupAvatar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";
import {
  KOALA_ACCESS_NOTE,
  KoalaAccessDialog,
  useKoalaAccessMutation,
} from "../../components/koala-access-ui";
import { queryClient } from "../../lib/query/query";
import type { KoalaChatsState } from "./koala-chats-data";
import { useKoalaChatsContext } from "./koala-chats-data";
import { useKoalaAgentRow } from "./koala-menu";
import { KoalaRowChatsKey, KoalaRowChatsList } from "./koala-sidebar-chats";
import { KoalaSectionFailed, koalaReadFailed, koalaSidebarRead } from "./koala-sidebar-read";
import type { KoalaTeamFaceBot } from "./koala-team-faces";
import { koalaTeamFaces } from "./koala-team-faces";

const TEAMS_KEY = ["koala-teams"] as const;

/**
 * Koala fork, team (21/11/2026), proposal approved by the owner: a team is like an agent made of
 * agents (name, members, leader). The sidebar lists teams below the agents; a team opens its
 * latest chat (or a new one), and its page creates or changes it.
 */
export function useKoalaTeams(given?: KoalaChatsState | null) {
  const context = useKoalaChatsContext();
  const state = given ?? context;
  // The app's own client: the team labels also show in places drawn outside its provider.
  const teams = useQuery(
    {
      queryKey: [...TEAMS_KEY, state?.list.data?.company?.name ?? ""],
      queryFn: () => state!.rpc.koalaTeams.list(),
      enabled: Boolean(state),
      staleTime: 0,
      // Koala fork, barra dell'owner (22/11/2026): a read that failed asks again by itself.
      ...koalaSidebarRead,
    },
    queryClient,
  );
  useEffect(() => {
    const changed = () => void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
    window.addEventListener("koala-access:changed", changed);
    return () => window.removeEventListener("koala-access:changed", changed);
  }, []);
  return teams;
}

const refreshTeams = () => queryClient.invalidateQueries({ queryKey: TEAMS_KEY });

export function KoalaTeamsSidebar({
  mini = false,
  bots = [],
}: {
  mini?: boolean;
  /** The agents' faces, so a team shows its members' koalas like a group. */
  bots?: readonly KoalaTeamFaceBot[];
}) {
  const state = useKoalaChatsContext();
  const teams = useKoalaTeams();
  const koalaRow = useKoalaAgentRow();
  const { t } = useLingui();
  const mutation = useKoalaAccessMutation();
  const [editing, setEditing] = useState<KoalaAgentTeamView | "new" | null>(null);
  if (!state || mini) return null;
  // A read that failed says so under the heading: the section was missing in silence.
  if (koalaReadFailed(teams))
    return (
      <KoalaSectionFailed
        section="teams"
        title={t`Teams`}
        text={t`Could not load the teams.`}
        busy={teams.isFetching}
        onRetry={() => void teams.refetch()}
      />
    );
  if (!teams.data || (!teams.data.teams.length && !teams.data.canCreate)) return null;
  const chats = state.list.data?.chats ?? [];
  const open = (team: KoalaAgentTeamView) =>
    mutation.run(async () => {
      const latest = chats
        .filter((chat) => chat.team?.id === team.id && !chat.oversight)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (latest) return state.select(latest);
      await state.createTeamChat(team.id);
    });
  return (
    <section data-koala-teams className="mt-3 flex flex-col gap-0.5">
      <div className="flex items-center justify-between px-2 pt-1 pb-0.5">
        <h2 className="text-body-sm text-muted-foreground">
          <Trans>Teams</Trans>
        </h2>
        {teams.data.canCreate ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`New team`}
            onClick={() => setEditing("new")}
          >
            <Plus aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {teams.data.teams.map((team) => {
        const open_ = chats.some(
          (chat) => chat.team?.id === team.id && chat.threadId === state.threadId,
        );
        const target = { teamId: team.id };
        return (
          <Fragment key={team.id}>
            <div
              data-koala-team={team.id}
              className={`group flex items-center gap-2 rounded-xl px-2 py-1.5 ${open_ ? "bg-sidebar-accent" : ""}`}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-3 text-start"
                disabled={mutation.busy}
                onClick={() => void open(team)}
              >
                <GroupAvatar
                  members={koalaTeamFaces(team, bots)}
                  size={koalaRow.avatar(false, false)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{team.name}</span>
                  <span className="block truncate text-body-sm text-muted-foreground">
                    {team.members.map((member) => member.name).join(", ")}
                  </span>
                </span>
              </button>
              {/* Koala fork, chat nella barra: the team's chats open under its row, as an agent's. */}
              <span data-koala-team-chats-key="">
                <KoalaRowChatsKey target={target} name={team.name} />
              </span>
              {team.canEdit ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t`Edit ${team.name}`}
                  onClick={() => setEditing(team)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <KoalaRowChatsList
              target={target}
              name={team.name}
              onNew={() => void mutation.run(() => state.createTeamChat(team.id))}
            />
          </Fragment>
        );
      })}
      {mutation.error ? (
        <p role="alert" className="px-2 text-body-sm text-destructive">
          {mutation.error}
        </p>
      ) : null}
      {editing ? (
        <KoalaTeamEditor
          team={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

/** The team's page: name, agents and leader; delete for who may change it. */
export function KoalaTeamEditor({
  team,
  onClose,
}: {
  team: KoalaAgentTeamView | null;
  onClose: () => void;
}) {
  const state = useKoalaChatsContext();
  const { t } = useLingui();
  const mutation = useKoalaAccessMutation();
  const nameId = useId();
  const [name, setName] = useState(team?.name ?? "");
  const [members, setMembers] = useState<string[]>(team?.members.map((member) => member.id) ?? []);
  const [leader, setLeader] = useState(team?.leaderBotId ?? "");
  const [deleting, setDeleting] = useState(false);
  if (!state) return null;
  const agents = (state.list.data?.agents ?? []).filter((agent) => agent.canCreate);
  const valid = name.trim().length > 0 && members.length > 0 && members.includes(leader);
  const save = () =>
    mutation.run(async () => {
      if (team)
        await state.rpc.koalaTeams.update({
          teamId: team.id,
          name: name.trim(),
          botIds: members,
          leaderBotId: leader,
        });
      else
        await state.rpc.koalaTeams.create({
          name: name.trim(),
          botIds: members,
          leaderBotId: leader,
        });
      await refreshTeams();
      await state.refresh();
      onClose();
    });
  if (deleting && team)
    return (
      <KoalaAccessDialog
        touchRows
        title={t`Delete ${team.name}?`}
        busy={mutation.busy}
        error={mutation.error}
        onClose={() => setDeleting(false)}
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              disabled={mutation.busy}
              onClick={() =>
                void mutation.run(async () => {
                  await state.rpc.koalaTeams.remove({ teamId: team.id });
                  await refreshTeams();
                  await state.refresh();
                  onClose();
                })
              }
            >
              <Trans>Delete team</Trans>
            </Button>
          </>
        }
      >
        <p className="text-body text-muted-foreground">
          <Trans>Its chats stay, as chats with its leader. Its agents are not touched.</Trans>
        </p>
      </KoalaAccessDialog>
    );
  return (
    <KoalaAccessDialog
      touchRows
      title={team ? team.name : t`New team`}
      busy={mutation.busy}
      error={mutation.error}
      onClose={onClose}
      footer={
        <>
          {team ? (
            <Button variant="outline" onClick={() => setDeleting(true)}>
              <Trans>Delete team</Trans>
            </Button>
          ) : null}
          <Button disabled={!valid || mutation.busy} onClick={() => void save()}>
            <Trans>Save</Trans>
          </Button>
        </>
      }
    >
      <label htmlFor={nameId} className="text-body font-medium">
        <Trans>Name</Trans>
      </label>
      <input
        id={nameId}
        data-koala-team-name
        value={name}
        maxLength={80}
        onChange={(event) => setName(event.target.value)}
        className="h-11 w-full rounded-xl border border-border bg-background px-3 text-body"
      />
      <h3 className="text-body font-medium">
        <Trans>Agents in the team</Trans>
      </h3>
      <div className="space-y-1">
        {agents.map((agent) => {
          const inTeam = members.includes(agent.id);
          return (
            <div key={agent.id} className="flex min-h-12 items-center gap-3">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  className="size-4 accent-foreground"
                  checked={inTeam}
                  onChange={(event) => {
                    setMembers((ids) =>
                      event.target.checked
                        ? [...ids, agent.id]
                        : ids.filter((id) => id !== agent.id),
                    );
                    if (!event.target.checked && leader === agent.id) setLeader("");
                    if (event.target.checked && !leader) setLeader(agent.id);
                  }}
                />
                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
              </label>
              {inTeam ? (
                <label className="flex items-center gap-2 text-body-sm text-muted-foreground">
                  <input
                    type="radio"
                    name="koala-team-leader"
                    className="size-4 accent-foreground"
                    checked={leader === agent.id}
                    onChange={() => setLeader(agent.id)}
                  />
                  <Trans>Leader</Trans>
                </label>
              ) : null}
            </div>
          );
        })}
      </div>
      <p className={KOALA_ACCESS_NOTE}>
        <Trans>
          In a team's chat the leader always answers; the other agents answer when you name them,
          when you reply to them, or when the leader hands them the work.
        </Trans>
      </p>
    </KoalaAccessDialog>
  );
}
