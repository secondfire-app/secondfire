import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaAccessCompany,
  KoalaAccessPerson,
  KoalaAccessTeam,
  KoalaAccessTeamAgent,
} from "@rakazo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from "@rakazo/ui-web";
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { KoalaAccessClient } from "./koala-access-data";
import {
  KOALA_ACCESS_CARD,
  KOALA_ACCESS_ROW,
  KOALA_ACCESS_ROW_ACTION,
  KoalaAccessAvatar,
  KoalaAccessCheck,
  KoalaAccessDialog,
  KoalaAccessFooter,
  KoalaAccessPill,
  KoalaAccessSearch,
  useKoalaAccessMutation,
} from "./koala-access-ui";

type Props = {
  company: KoalaAccessCompany;
  api: KoalaAccessClient;
  onChanged: () => Promise<unknown>;
};
export function KoalaAccessTeams(props: Props) {
  const { t } = useLingui();
  const { company } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const teams = company.teams.filter(
    (team) => company.me.canManageTeams || company.me.ledTeamIds.includes(team.id),
  );
  const team = teams.find((row) => row.id === selected);
  return team ? (
    <KoalaAccessTeamDetail {...props} team={team} onBack={() => setSelected(null)} />
  ) : (
    <section data-testid="koala-access-teams" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body-lg font-semibold">
          <Trans>Teams</Trans> <span className="ml-1 text-muted-foreground">{teams.length}</span>
        </h2>
        {company.me.canManageTeams ? (
          <Button variant="outline" className="rounded-full" onClick={() => setCreating(true)}>
            <Plus size={14} />
            <Trans>New team</Trans>
          </Button>
        ) : null}
      </div>
      <div className={KOALA_ACCESS_CARD}>
        {teams.map((row) => {
          const leader = company.people.find((person) => person.userId === row.leaderUserId);
          return (
            <button
              type="button"
              key={row.id}
              aria-label={t`Open ${row.name}`}
              onClick={() => setSelected(row.id)}
              className={`${KOALA_ACCESS_ROW} w-full text-left hover:bg-muted/50`}
            >
              <KoalaAccessAvatar kind="team" name={row.name} />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-medium">{row.name}</span>
                <span className="mt-1 flex flex-wrap gap-x-2.5 gap-y-1 text-body-sm text-muted-foreground">
                  <span>
                    {plural(row.memberIds.length, { one: "# person", other: "# people" })}
                  </span>
                  {leader ? (
                    <span className="opacity-70">
                      <Trans>Leader {leader.name}</Trans>
                    </span>
                  ) : null}
                </span>
              </span>
              <ChevronRight size={16} className="text-muted-foreground" />
            </button>
          );
        })}
      </div>
      <p className="text-body-sm leading-relaxed text-muted-foreground">
        <Trans>
          A team gives the same agents to several people. A person can belong to more than one team.
        </Trans>
      </p>
      {creating ? (
        <TeamNameDialog
          api={props.api}
          onChanged={props.onChanged}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </section>
  );
}

function TeamNameDialog({
  api,
  onChanged,
  onClose,
  team,
}: {
  api: KoalaAccessClient;
  onChanged: Props["onChanged"];
  onClose: () => void;
  team?: KoalaAccessTeam;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(team?.name ?? "");
  const nameId = useId();
  const mutation = useKoalaAccessMutation();
  const save = () =>
    void mutation.run(async () => {
      await api.teamSave({ ...(team ? { teamId: team.id } : {}), name: name.trim() });
      await onChanged();
      onClose();
    });
  return (
    <KoalaAccessDialog
      title={team ? t`Rename team` : t`New team`}
      onClose={onClose}
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={save}
          busy={mutation.busy}
          disabled={!name.trim() || name.trim() === team?.name}
        />
      }
    >
      <label htmlFor={nameId} className="space-y-2">
        <span className="block">
          <Trans>Team name</Trans>
        </span>
        <Input
          id={nameId}
          autoFocus
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && name.trim() && !event.nativeEvent.isComposing) save();
          }}
        />
      </label>
    </KoalaAccessDialog>
  );
}

function KoalaAccessTeamDetail({
  company,
  team,
  api,
  onChanged,
  onBack,
}: Props & { team: KoalaAccessTeam; onBack: () => void }) {
  const { t } = useLingui();
  const [agents, setAgents] = useState<KoalaAccessTeamAgent[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [dialog, setDialog] = useState<"add" | "leader" | "rename" | "delete" | null>(null);
  const [removing, setRemoving] = useState<KoalaAccessPerson | null>(null);
  const mutation = useKoalaAccessMutation();
  const leader = company.people.find((person) => person.userId === team.leaderUserId);
  const members = company.people
    .filter((person) => team.memberIds.includes(person.userId))
    .sort(
      (a, b) => Number(b.userId === team.leaderUserId) - Number(a.userId === team.leaderUserId),
    );
  useEffect(() => {
    let active = true;
    setAgents(null);
    setLoadError(false);
    void api
      .team({ teamId: team.id })
      .then((result) => {
        if (active) setAgents(result.agents);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [api, team.id, company]);
  return (
    <section data-testid="koala-access-team" className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" className="px-0" onClick={onBack}>
          <ChevronLeft size={16} />
          <Trans>Teams</Trans>
        </Button>
        {company.me.canManageTeams ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={t`Team actions`} />}
            >
              <MoreHorizontal size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setDialog("rename")}>
                <Trans>Rename team</Trans>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDialog("delete")}>
                <Trans>Delete team</Trans>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <h2 className="text-heading2 font-semibold">{team.name}</h2>
      <div>
        <h3 className="mb-3 text-body font-medium">
          <Trans context="Koala company role pill">Team leader</Trans>
        </h3>
        <div className={KOALA_ACCESS_CARD}>
          <div className={KOALA_ACCESS_ROW}>
            <KoalaAccessAvatar name={leader?.name ?? ""} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium">{leader?.name ?? t`No team leader`}</p>
              <p className="mt-1 text-body-sm text-muted-foreground">
                <Trans>Adds and removes people from this team.</Trans>
              </p>
            </div>
            {company.me.canManageTeams ? (
              <Button
                variant="outline"
                className={KOALA_ACCESS_ROW_ACTION}
                onClick={() => setDialog("leader")}
              >
                <Trans>Change</Trans>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-body font-medium">
            <Trans>People</Trans>{" "}
            <span className="ml-1 text-muted-foreground">{members.length}</span>
          </h3>
          <Button
            variant="outline"
            className={KOALA_ACCESS_ROW_ACTION}
            aria-label={t`Add people`}
            onClick={() => setDialog("add")}
          >
            <Plus size={14} />
            <Trans>Add</Trans>
          </Button>
        </div>
        <div className={KOALA_ACCESS_CARD}>
          {members.map((person) => (
            <div key={person.userId} className={KOALA_ACCESS_ROW} data-person-id={person.userId}>
              <KoalaAccessAvatar name={person.name} />
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium">{person.name}</p>
                {person.userId === team.leaderUserId ? (
                  <p className="mt-1 text-body-sm text-muted-foreground">
                    <Trans context="Koala company role pill">Team leader</Trans>
                  </p>
                ) : null}
              </div>
              {person.userId !== team.leaderUserId ? (
                <Button
                  variant="outline"
                  className={KOALA_ACCESS_ROW_ACTION}
                  aria-label={t`Remove ${person.name}`}
                  onClick={() => setRemoving(person)}
                >
                  <Trans context="Koala team membership">Remove</Trans>
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <div className="text-body-sm leading-relaxed text-muted-foreground">
        {agents?.length ? (
          <h3 className="mb-3 text-body font-medium text-foreground">
            <Trans>Agents it uses</Trans>{" "}
            <span className="ml-1 text-muted-foreground">{agents.length}</span>
          </h3>
        ) : null}
        {loadError ? (
          <Trans>Could not load this team's agents.</Trans>
        ) : agents === null ? (
          <Trans>Loading agents…</Trans>
        ) : agents.length ? (
          <div className={KOALA_ACCESS_CARD}>
            {agents.map((agent) => (
              <div key={agent.id} data-team-agent={agent.id} className={KOALA_ACCESS_ROW}>
                <div className="min-w-0 flex-1">
                  <p className="text-body font-medium text-foreground">{agent.name}</p>
                  <p className="mt-1 text-body-sm">
                    {agent.source === "team" ? (
                      <Trans>Team access</Trans>
                    ) : (
                      <Trans>Company access</Trans>
                    )}
                  </p>
                </div>
                <KoalaAccessPill>
                  {agent.level === "full" ? <Trans>Full</Trans> : <Trans>Limited</Trans>}
                </KoalaAccessPill>
              </div>
            ))}
          </div>
        ) : (
          <Trans>{team.name} does not use any agents yet.</Trans>
        )}
      </div>
      {dialog === "add" || dialog === "leader" ? (
        <TeamPeopleDialog
          {...{ company, team, api, onChanged }}
          mode={dialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === "rename" ? (
        <TeamNameDialog {...{ api, onChanged, team }} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === "delete" ? (
        <KoalaAccessDialog
          title={t`Delete ${team.name}?`}
          onClose={() => setDialog(null)}
          {...mutation}
          footer={
            <KoalaAccessFooter
              onCancel={() => setDialog(null)}
              busy={mutation.busy}
              label={<Trans>Delete team</Trans>}
              onSave={() =>
                void mutation.run(async () => {
                  await api.teamRemove({ teamId: team.id });
                  await onChanged();
                  onBack();
                })
              }
            />
          }
        >
          <p className="text-body leading-relaxed">
            <Trans>
              Its agent access will be removed. People stay in the company and in their other teams.
            </Trans>
          </p>
        </KoalaAccessDialog>
      ) : null}
      {removing ? (
        <TeamRemoveDialog
          {...{ api, team, company, onChanged }}
          person={removing}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </section>
  );
}

function TeamPeopleDialog({
  company,
  team,
  api,
  onChanged,
  mode,
  onClose,
}: Props & { team: KoalaAccessTeam; mode: "add" | "leader"; onClose: () => void }) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>(
    mode === "leader" && team.leaderUserId ? [team.leaderUserId] : [],
  );
  const mutation = useKoalaAccessMutation();
  const people = company.people.filter(
    (person) =>
      (mode === "leader" || !team.memberIds.includes(person.userId)) &&
      `${person.name} ${person.email}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const save = () =>
    void mutation.run(async () => {
      if (mode === "leader") await api.teamLeader({ teamId: team.id, userId: selected[0] ?? null });
      else
        for (const userId of selected) {
          await api.teamMember({ teamId: team.id, userId, present: true });
          setSelected((current) => current.filter((id) => id !== userId));
        }
      await onChanged();
      onClose();
    });
  return (
    <KoalaAccessDialog
      title={mode === "leader" ? t`Choose the team leader` : t`Add to ${team.name}`}
      onClose={onClose}
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={save}
          busy={mutation.busy}
          disabled={mode === "add" && !selected.length}
          label={mode === "add" ? <Trans>Add</Trans> : undefined}
        />
      }
    >
      <KoalaAccessSearch label={t`Search people`} value={query} onChange={setQuery} />
      <div className="divide-y divide-border">
        {mode === "leader" ? (
          <KoalaAccessCheck checked={!selected.length} onChange={() => setSelected([])}>
            <Trans>No team leader</Trans>
          </KoalaAccessCheck>
        ) : null}
        {people.map((person) => (
          <KoalaAccessCheck
            key={person.userId}
            checked={selected.includes(person.userId)}
            onChange={(checked) =>
              setSelected((current) =>
                mode === "leader"
                  ? checked
                    ? [person.userId]
                    : []
                  : checked
                    ? [...current, person.userId]
                    : current.filter((id) => id !== person.userId),
              )
            }
          >
            <span className="flex items-center gap-3">
              <KoalaAccessAvatar name={person.name} small />
              <span>
                <span className="block font-medium">{person.name}</span>
                <span className="block text-body-sm text-muted-foreground">
                  {company.teams
                    .filter((row) => person.teamIds.includes(row.id))
                    .map((row) => row.name)
                    .join(", ") || t`No team`}
                </span>
              </span>
            </span>
          </KoalaAccessCheck>
        ))}
      </div>
    </KoalaAccessDialog>
  );
}

function TeamRemoveDialog({
  api,
  team,
  company,
  person,
  onChanged,
  onClose,
}: {
  api: KoalaAccessClient;
  team: KoalaAccessTeam;
  company: KoalaAccessCompany;
  person: KoalaAccessPerson;
  onChanged: Props["onChanged"];
  onClose: () => void;
}) {
  const { t, i18n } = useLingui();
  const [agents, setAgents] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const mutation = useKoalaAccessMutation();
  useEffect(() => {
    let active = true;
    void api
      .removalPreview({ teamId: team.id, userId: person.userId })
      .then((result) => {
        if (active) setAgents(result.agents.map((agent) => agent.name));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [api, team.id, person.userId]);
  // The lost agents come from the person's effective access before and after the removal.
  const names = new Intl.ListFormat(i18n?.locale || "en", { type: "conjunction" }).format(
    agents ?? [],
  );
  const otherTeams = person.teamIds.some((id) => id !== team.id);
  return (
    <KoalaAccessDialog
      title={t`Remove ${person.name} from ${team.name}?`}
      onClose={onClose}
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          busy={mutation.busy}
          disabled={agents === null}
          label={<Trans>Remove from team</Trans>}
          onSave={() =>
            void mutation.run(async () => {
              await api.teamMember({ teamId: team.id, userId: person.userId, present: false });
              await onChanged();
              onClose();
            })
          }
        />
      }
    >
      <p data-testid="koala-access-removal-effect" className="text-body leading-relaxed">
        {failed ? (
          <Trans>Could not check which agents this person would lose. Close and try again.</Trans>
        ) : agents === null ? (
          <Trans>Checking agent access…</Trans>
        ) : agents.length ? (
          <Trans>
            {person.name} will no longer use the agents given to {team.name}: {names}.
          </Trans>
        ) : (
          <Trans>{person.name} does not lose any agent.</Trans>
        )}
      </p>
      {agents?.length ? (
        <p className="text-body-sm leading-relaxed text-muted-foreground">
          <Trans>Chats they opened remain theirs to read, without writing.</Trans>
        </p>
      ) : null}
      {agents ? (
        <p className="text-body-sm leading-relaxed text-muted-foreground">
          <Trans>Access given to {person.name} directly does not change.</Trans>{" "}
          {otherTeams ? (
            <Trans>{person.name} stays in the company and in their other teams.</Trans>
          ) : (
            <Trans>{person.name} stays in the company.</Trans>
          )}
          {/* A team leader is only told about the agents the leader can see. */}
          {company.me.canManageTeams ? null : (
            <>
              {" "}
              <Trans>This counts only the agents you can see.</Trans>
            </>
          )}
        </p>
      ) : null}
    </KoalaAccessDialog>
  );
}
