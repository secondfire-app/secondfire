import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaAccessCompany,
  KoalaAccessPerson,
  KoalaCompanyRole,
  KoalaPrivateChatPolicy,
} from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { LockKeyhole, Plus, ShieldPlus } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useState } from "react";
import { useQueryUserId } from "../lib/query/query";
import type { KoalaAccessClient } from "./koala-access-data";
import { useKoalaAccessActions, useKoalaAccessCompany } from "./koala-access-data";
import { KoalaAccessTeams } from "./koala-access-teams";
import {
  KOALA_ACCESS_CARD,
  KOALA_ACCESS_NOTE,
  KOALA_ACCESS_ROW,
  KOALA_ACCESS_ROW_ACTION,
  KoalaAccessAvatar,
  KoalaAccessCheck,
  KoalaAccessChoice,
  KoalaAccessDialog,
  KoalaAccessFooter,
  KoalaAccessPill,
  useKoalaAccessMutation,
} from "./koala-access-ui";
import { KoalaOfficeRequests } from "./koala-installation-proposals";
import { KoalaResourceAccess } from "./koala-resource-access";

/** The original settings remain the profile and the complete one-person experience. */
export function koalaAccessCompanySettings<P extends object>(Profile: ComponentType<P>) {
  return function KoalaCompanySettings(props: P) {
    const company = useKoalaAccessCompany();
    const actions = useKoalaAccessActions();
    const userId = useQueryUserId();
    if (!company.data)
      return (
        <p className="text-body-sm text-muted-foreground" role="status">
          {company.isError ? (
            <Trans>Could not load company access. Reopen settings to try again.</Trans>
          ) : (
            <Trans>Loading company settings…</Trans>
          )}
        </p>
      );
    return (
      <KoalaAccessCompanyView
        company={company.data}
        userId={userId}
        {...actions}
        profile={<Profile {...props} />}
      />
    );
  };
}

function RoleName({ role }: { role: KoalaCompanyRole }) {
  if (role === "owner") return <Trans>Owner</Trans>;
  if (role === "companyAdmin") return <Trans>Company administrator</Trans>;
  if (role === "teamLeader") return <Trans context="Koala company role pill">Team leader</Trans>;
  return <Trans>Member</Trans>;
}

export function KoalaAccessCompanyView({
  company,
  userId,
  api,
  onChanged,
  profile,
}: {
  company: KoalaAccessCompany;
  userId: string | null;
  api: KoalaAccessClient;
  onChanged: () => Promise<unknown>;
  profile: ReactNode;
}) {
  const { t } = useLingui();
  const manager = company.me.canManageTeams;
  const canSeeTeams = manager || company.me.ledTeamIds.length > 0;
  // Koala fork, rifinitura (21/11/2026): the space's settings open on its company, with the
  // koala's color in sight, as in the drafts «koala dell'azienda» 4 and 5.
  const [chosen, setChosen] = useState<"people" | "teams" | "privacy" | "profile" | "resources">(
    "profile",
  );
  const [singlePermissions, setSinglePermissions] = useState(false);
  const [editing, setEditing] = useState<{
    person: KoalaAccessPerson;
    suggestAdmin?: boolean;
  } | null>(null);
  const tab =
    (chosen === "people" && !manager) || (chosen === "teams" && !canSeeTeams) ? "profile" : chosen;
  if (!company.me.shared)
    return (
      <>
        {profile}
        {
          <details onToggle={(event) => setSinglePermissions(event.currentTarget.open)}>
            <summary>Permessi e deleghe</summary>
            {singlePermissions && (
              <>
                <KoalaOfficeRequests manager={manager} />
                {manager && <KoalaResourceAccess company={company} />}
              </>
            )}
          </details>
        }
      </>
    );
  const tabs: Array<{ id: typeof tab; label: ReactNode }> = [
    ...(manager
      ? [
          { id: "profile" as const, label: <Trans>Company</Trans> },
          { id: "people" as const, label: <Trans>People</Trans> },
          { id: "resources" as const, label: "Permessi" },
        ]
      : [
          { id: "profile" as const, label: <Trans>Profile</Trans> },
          { id: "resources" as const, label: "Servizi" },
        ]),
    ...(canSeeTeams ? [{ id: "teams" as const, label: <Trans>Teams</Trans> }] : []),
    { id: "privacy", label: <Trans>Privacy</Trans> },
  ];
  return (
    <div data-testid="koala-access-company" className="space-y-6">
      <div
        role="tablist"
        aria-label={t`Company settings`}
        className="flex w-full gap-1 rounded-lg bg-muted p-1"
      >
        {tabs.map((item) => (
          <button
            type="button"
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setChosen(item.id)}
            className={`min-h-[34px] flex-1 rounded-md px-2 text-body-sm font-medium focus-visible:outline-ring ${tab === item.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === "people" ? (
        <KoalaAccessPeople
          company={company}
          userId={userId}
          onEdit={(person, suggestAdmin) => setEditing({ person, suggestAdmin })}
          onInvite={() => setChosen("profile")}
        />
      ) : null}
      {tab === "teams" ? <KoalaAccessTeams {...{ company, api, onChanged }} /> : null}
      {tab === "privacy" ? (
        <KoalaAccessPrivacy
          key={company.privacy.history[0]?.id ?? "initial"}
          {...{ company, api, onChanged }}
        />
      ) : null}
      {tab === "resources" && (
        <>
          <KoalaOfficeRequests manager={manager} />
          {manager && <KoalaResourceAccess company={company} />}
        </>
      )}
      {tab === "profile" ? profile : null}
      {editing &&
      manager &&
      (company.me.canAppointCompanyAdmins || editing.person.role !== "companyAdmin") ? (
        <KoalaAccessRoleDialog
          {...{ company, api, onChanged }}
          person={editing.person}
          suggestAdmin={editing.suggestAdmin}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function KoalaAccessPeople({
  company,
  userId,
  onEdit,
  onInvite,
}: {
  company: KoalaAccessCompany;
  userId: string | null;
  onEdit: (person: KoalaAccessPerson, suggestAdmin?: boolean) => void;
  onInvite: () => void;
}) {
  const { t } = useLingui();
  return (
    <section data-testid="koala-access-people" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body-lg font-semibold">
          <Trans>People</Trans>{" "}
          <span className="ml-1 text-muted-foreground">{company.people.length}</span>
        </h2>
        {company.me.role === "owner" ? (
          <Button variant="outline" className="rounded-full" onClick={onInvite}>
            <Plus size={14} />
            <Trans>Invite</Trans>
          </Button>
        ) : null}
      </div>
      <div className={KOALA_ACCESS_CARD}>
        {company.people.map((person) => {
          const teams = company.teams
            .filter((team) => person.teamIds.includes(team.id))
            .map((team) =>
              person.ledTeamIds.includes(team.id) ? t`Leads ${team.name}` : team.name,
            )
            .join(", ");
          const editable =
            person.role !== "owner" &&
            (company.me.canAppointCompanyAdmins || person.role !== "companyAdmin");
          return (
            // On a phone the role sits under the name, so the name has the whole row to itself.
            <div
              key={person.userId}
              data-testid="koala-access-person"
              className={`${KOALA_ACCESS_ROW} max-sm:grid max-sm:grid-cols-[auto_auto_minmax(0,1fr)] max-sm:gap-x-2.5 max-sm:gap-y-1.5 max-sm:px-3`}
            >
              <span className="max-sm:row-span-2 max-sm:self-start">
                <KoalaAccessAvatar name={person.name} />
              </span>
              <div className="min-w-0 flex-1 max-sm:contents">
                <p className="flex min-w-0 text-body font-medium max-sm:col-span-2 max-sm:col-start-2">
                  <span className="truncate">{person.name}</span>
                  {person.userId === userId ? (
                    <span className="ml-2 shrink-0 font-normal text-muted-foreground">
                      <Trans>you</Trans>
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 truncate text-body-sm text-muted-foreground max-sm:col-start-3 max-sm:row-start-2 max-sm:mt-0 max-sm:self-center">
                  {teams || t`No team`}
                </p>
              </div>
              {/* The owner's short way: the role window opens already on company administrator. On a
                  phone it was a bare shield that opened the same window as the role beside it: there
                  the role alone stays. */}
              {company.me.canAppointCompanyAdmins && person.role === "member" ? (
                <Button
                  variant="outline"
                  className={`${KOALA_ACCESS_ROW_ACTION} max-sm:hidden`}
                  aria-label={t`Make ${person.name} a company administrator`}
                  title={t`Make company administrator`}
                  onClick={() => onEdit(person, true)}
                >
                  <ShieldPlus size={14} aria-hidden="true" />
                  <Trans>Make company administrator</Trans>
                </Button>
              ) : null}
              <span className="flex shrink-0 max-sm:col-start-2 max-sm:row-start-2">
                <KoalaAccessPill
                  label={t`Change role for ${person.name}`}
                  onClick={editable ? () => onEdit(person) : undefined}
                >
                  <RoleName role={person.role} />
                </KoalaAccessPill>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function KoalaAccessRoleDialog({
  company,
  person,
  suggestAdmin = false,
  api,
  onChanged,
  onClose,
}: {
  company: KoalaAccessCompany;
  person: KoalaAccessPerson;
  /** Opens with company administrator already chosen, so one more tap on Save confirms it. */
  suggestAdmin?: boolean;
  api: KoalaAccessClient;
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [role, setRole] = useState<"companyAdmin" | "teamLeader" | "member">(
    suggestAdmin && company.me.canAppointCompanyAdmins
      ? "companyAdmin"
      : person.role === "owner"
        ? "member"
        : person.role,
  );
  const [teamIds, setTeamIds] = useState(person.ledTeamIds);
  const mutation = useKoalaAccessMutation();
  const dirty =
    role !== person.role ||
    (role === "teamLeader" &&
      [...teamIds].sort().join("\n") !== [...person.ledTeamIds].sort().join("\n"));
  return (
    <KoalaAccessDialog
      title={t`Role of ${person.name}`}
      onClose={onClose}
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          busy={mutation.busy}
          disabled={!dirty || (role === "teamLeader" && !teamIds.length)}
          onSave={() =>
            void mutation.run(async () => {
              await api.personRole({
                userId: person.userId,
                role,
                teamIds: role === "teamLeader" ? teamIds : [],
              });
              await onChanged();
              onClose();
            })
          }
        />
      }
    >
      {company.me.canAppointCompanyAdmins ? (
        <KoalaAccessChoice
          name="company-role"
          value="companyAdmin"
          checked={role === "companyAdmin"}
          onChange={() => setRole("companyAdmin")}
          title={<Trans>Company administrator</Trans>}
          description={<Trans>Creates agents and teams, and decides who can use what.</Trans>}
        />
      ) : null}
      <KoalaAccessChoice
        name="company-role"
        value="teamLeader"
        checked={role === "teamLeader"}
        onChange={() => setRole("teamLeader")}
        title={<Trans>Team leader</Trans>}
        description={<Trans>Adds and removes people from the teams they lead.</Trans>}
      />
      {role === "teamLeader" ? (
        <div className="pl-4">
          <h3 className="mb-1 text-body-sm font-medium">
            <Trans>Which teams do they lead?</Trans>
          </h3>
          {company.teams.map((team) => (
            <KoalaAccessCheck
              key={team.id}
              checked={teamIds.includes(team.id)}
              onChange={(checked) =>
                setTeamIds((current) =>
                  checked ? [...current, team.id] : current.filter((id) => id !== team.id),
                )
              }
            >
              {team.name}
            </KoalaAccessCheck>
          ))}
          {company.teams.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">
              <Trans>Create a team first.</Trans>
            </p>
          ) : null}
        </div>
      ) : null}
      <KoalaAccessChoice
        name="company-role"
        value="member"
        checked={role === "member"}
        onChange={() => setRole("member")}
        title={<Trans>Member</Trans>}
        description={<Trans>Uses the agents they have access to.</Trans>}
      />
    </KoalaAccessDialog>
  );
}

function KoalaAccessPrivacy({
  company,
  api,
  onChanged,
}: {
  company: KoalaAccessCompany;
  api: KoalaAccessClient;
  onChanged: () => Promise<unknown>;
}) {
  const { t, i18n } = useLingui();
  const [policy, setPolicy] = useState(company.privacy.policy);
  const mutation = useKoalaAccessMutation();
  const owner = company.people.find((person) => person.role === "owner")?.name ?? t`the owner`;
  const administrators = company.people
    .filter((person) => person.role === "companyAdmin")
    .map((person) => person.name);
  const readers = [owner, ...administrators].join(", ");
  const options: Array<{ value: KoalaPrivateChatPolicy; title: string; description: string }> = [
    {
      value: "nobody",
      title: t`Nobody`,
      description: t`Only the person who opened a private chat can read it.`,
    },
    {
      value: "owner",
      title: t`Only the owner`,
      description: t`${owner} can read everyone's private chats.`,
    },
    {
      value: "owner_and_admins",
      title: t`Owner and company administrators`,
      description: t`${readers}, and anyone who becomes a company administrator later.`,
    },
  ];
  const latest = company.privacy.history[0];
  const date = (value: string) =>
    new Date(value).toLocaleString(i18n?.locale || "en", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  return (
    <section data-testid="koala-access-privacy" className="space-y-5">
      <h2 className="text-body-lg font-semibold">
        <Trans>Who can read private chats?</Trans>
      </h2>
      <p className="text-body-sm leading-relaxed text-muted-foreground">
        <Trans>This is the company rule for private chats. Only the owner can change it.</Trans>
      </p>
      {company.me.canManagePrivacy ? (
        <>
          <fieldset disabled={mutation.busy} className="space-y-3">
            {options.map((option) => (
              <KoalaAccessChoice
                key={option.value}
                name="private-chat-policy"
                value={option.value}
                checked={policy === option.value}
                onChange={() => setPolicy(option.value)}
                title={option.title}
                description={option.description}
              />
            ))}
          </fieldset>
          {/* Before the note: on a phone the note would push the command below the fold. */}
          <div className="flex justify-end">
            <Button
              className="rounded-full"
              disabled={mutation.busy || policy === company.privacy.policy}
              onClick={() =>
                void mutation.run(async () => {
                  await api.privacySet({ policy });
                  await onChanged();
                })
              }
            >
              <Trans>Save</Trans>
            </Button>
          </div>
          <p className={KOALA_ACCESS_NOTE}>
            <Trans>
              Everyone can see this rule. If you allow more readers, the change will apply only to
              messages written after it. If you allow fewer readers, it takes effect immediately.
              Every person receives a notice.
            </Trans>
          </p>
        </>
      ) : (
        <>
          <div
            data-testid="koala-access-privacy-answer"
            className="flex items-start gap-3 rounded-xl border border-border p-4 text-body leading-relaxed text-foreground"
          >
            <LockKeyhole size={18} className="mt-0.5 shrink-0" />
            <p>
              {policy === "nobody" ? (
                <Trans>Only you can read your private chats.</Trans>
              ) : policy === "owner" ? (
                <Trans>You and the owner, {owner}, can read your private chats.</Trans>
              ) : (
                <Trans>
                  You, the owner and company administrators ({readers}) can read your private chats.
                </Trans>
              )}
            </p>
          </div>
          <p className="text-body-sm leading-relaxed text-muted-foreground">
            {latest ? (
              <Trans>
                Decided by {latest.changedByName} on {date(latest.createdAt)}. You will receive a
                notice if this changes.
              </Trans>
            ) : (
              <Trans>You will receive a notice if this changes.</Trans>
            )}
          </p>
        </>
      )}
      {mutation.error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {mutation.error}
        </p>
      ) : null}
      {company.privacy.history.length ? (
        <div className="border-t border-border pt-4">
          <h3 className="mb-3 text-body-sm font-medium">
            <Trans>Rule history</Trans>
          </h3>
          <ol className="space-y-3">
            {company.privacy.history.map((entry) => (
              <li key={entry.id} className="text-body-sm">
                <span className="block">
                  {options.find((option) => option.value === entry.policy)?.title}
                </span>
                <span className="mt-1 block text-muted-foreground">
                  {entry.changedByName}{" "}
                  <time dateTime={entry.createdAt} className="ml-2 opacity-70">
                    {date(entry.createdAt)}
                  </time>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
