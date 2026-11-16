import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaAccessAgent,
  KoalaAccessCompany,
  KoalaAccessGrant,
  KoalaAccessLevel,
} from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ChevronLeft, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import type { KoalaBoundarySelection } from "./koala-access-boundaries";
import {
  KOALA_DEFAULT_BOUNDARIES,
  KoalaAccessBoundariesEditor,
  KoalaBoundarySummary,
} from "./koala-access-boundaries";
import type { KoalaAccessClient } from "./koala-access-data";
import {
  KOALA_ACCESS_NOTE,
  KoalaAccessAvatar,
  KoalaAccessCheck,
  KoalaAccessChoice,
  KoalaAccessDialog,
  KoalaAccessFooter,
  KoalaAccessPill,
  KoalaAccessSearch,
  useKoalaAccessMutation,
} from "./koala-access-ui";

type Recipient =
  | { recipient: "everyone"; name: string }
  | { recipient: "team"; teamId: string; name: string }
  | { recipient: "user"; userId: string; name: string };
type Props = {
  bot: { id: string; name: string };
  company: KoalaAccessCompany;
  agent: KoalaAccessAgent;
  api: KoalaAccessClient;
  onChanged: () => Promise<unknown>;
  onBack: () => void;
};

function Level({ value }: { value: KoalaAccessLevel }) {
  return value === "full" ? (
    <Trans>Full</Trans>
  ) : value === "limited" ? (
    <Trans>Limited</Trans>
  ) : (
    <Trans>Hidden</Trans>
  );
}

export function KoalaAccessAgentView({ bot, company, agent, api, onChanged, onBack }: Props) {
  const { t } = useLingui();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{
    recipients: Recipient[];
    grant?: KoalaAccessGrant;
  } | null>(null);
  const recipientFor = (grant: KoalaAccessGrant): Recipient =>
    grant.recipient === "everyone"
      ? { recipient: "everyone", name: t`Everyone in the company` }
      : grant.recipient === "team"
        ? {
            recipient: "team",
            teamId: grant.teamId!,
            name: company.teams.find((team) => team.id === grant.teamId)?.name ?? t`Team`,
          }
        : {
            recipient: "user",
            userId: grant.userId!,
            name:
              company.people.find((person) => person.userId === grant.userId)?.name ?? t`Person`,
          };
  const companyGranted = agent.grants.some((grant) => grant.recipient === "everyone");
  const combinedTeams = company.people.some(
    (person) =>
      !agent.grants.some((grant) => grant.userId === person.userId) &&
      agent.grants.filter((grant) => grant.teamId && person.teamIds.includes(grant.teamId)).length >
        1,
  );
  return (
    <section data-testid="koala-access-agent" className="space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" aria-label={t`Back`} onClick={onBack}>
          <ChevronLeft size={18} />
        </Button>
        <h2 className="text-body-lg font-semibold">
          <Trans>Who can use it</Trans>
        </h2>
      </div>
      {agent.grants.length === 0 ? (
        <p className={KOALA_ACCESS_NOTE}>
          <span className="text-foreground">
            <Trans>For now, only the owner and company administrators see it.</Trans>
          </span>{" "}
          <Trans>Add the whole company, a team or a person so others can use it.</Trans>
        </p>
      ) : null}
      {(["everyone", "team", "user"] as const).map((kind) => {
        const grants = agent.grants
          .filter((grant) => grant.recipient === kind)
          .sort((a, b) => recipientFor(a).name.localeCompare(recipientFor(b).name));
        if (!grants.length) return null;
        return (
          <div key={kind}>
            <h3 className="mb-2 text-body font-medium">
              {kind === "everyone" ? (
                <Trans>Company</Trans>
              ) : kind === "team" ? (
                <Trans>Teams</Trans>
              ) : (
                <Trans>People</Trans>
              )}
              {kind !== "everyone" ? (
                <span className="ml-2 text-muted-foreground">{grants.length}</span>
              ) : null}
            </h3>
            <div className="divide-y divide-border">
              {grants.map((grant) => {
                const recipient = recipientFor(grant);
                const preset = company.boundaries.find(
                  (boundary) => boundary.id === grant.boundaryId,
                );
                return (
                  <div
                    key={grant.id}
                    data-access-recipient={kind}
                    className="flex min-h-13 items-center gap-3 py-3"
                  >
                    <KoalaAccessAvatar kind={kind} name={recipient.name} small />
                    <div className="min-w-0 flex-1">
                      <p className="text-body font-medium">{recipient.name}</p>
                      <p className="mt-0.5 text-body-sm text-muted-foreground">
                        {grant.level === "full" ? (
                          <Trans>Everything open</Trans>
                        ) : grant.level === "hidden" ? (
                          <Trans>Does not see {bot.name}</Trans>
                        ) : (
                          (preset?.name ?? <Trans>Own boundaries</Trans>)
                        )}
                      </p>
                    </div>
                    <KoalaAccessPill
                      label={t`Access for ${recipient.name}`}
                      onClick={() => setEditing({ recipients: [recipient], grant })}
                    >
                      <Level value={grant.level} />
                    </KoalaAccessPill>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-body font-medium text-foreground hover:opacity-80"
        onClick={() => setAdding(true)}
      >
        <span className="flex size-7 items-center justify-center rounded-full border border-dashed border-border">
          <Plus size={15} />
        </span>
        <Trans>Add team or person</Trans>
      </button>
      {agent.grants.length ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>Owners and company administrators always see it.</Trans>
        </p>
      ) : null}
      {agent.grants.length ? (
        <div className={`${KOALA_ACCESS_NOTE} space-y-2`}>
          <h3 className="font-medium text-foreground">
            <Trans>Which access takes priority?</Trans>
          </h3>
          <p>
            {companyGranted ? (
              <Trans>
                The closest access to the person applies: personal access, then team access, then
                company access.
              </Trans>
            ) : (
              <Trans>
                The closest access to the person applies: personal access, then team access. Anyone
                outside this list does not see {bot.name}.
              </Trans>
            )}
          </p>
          {combinedTeams ? (
            <p>
              <Trans>A person in two teams has everything both team accesses allow.</Trans>
            </p>
          ) : null}
        </div>
      ) : null}
      {adding ? (
        <KoalaAccessAddRecipient
          {...{ company, agent }}
          onClose={() => setAdding(false)}
          onNext={(recipients) => {
            setAdding(false);
            setEditing({ recipients });
          }}
        />
      ) : null}
      {editing ? (
        <KoalaAccessGrantEditor
          {...{ bot, company, api, onChanged }}
          {...editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

function KoalaAccessAddRecipient({
  company,
  agent,
  onClose,
  onNext,
}: {
  company: KoalaAccessCompany;
  agent: KoalaAccessAgent;
  onClose: () => void;
  onNext: (recipients: Recipient[]) => void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Recipient[]>([]);
  const everyone: Recipient = { recipient: "everyone", name: t`Everyone in the company` };
  const candidates: Recipient[] = [
    ...(!agent.grants.some((grant) => grant.recipient === "everyone") ? [everyone] : []),
    ...company.teams
      .filter((team) => !agent.grants.some((grant) => grant.teamId === team.id))
      .map((team) => ({ recipient: "team" as const, teamId: team.id, name: team.name })),
    ...company.people
      .filter(
        (person) =>
          person.role !== "owner" &&
          person.role !== "companyAdmin" &&
          !agent.grants.some((grant) => grant.userId === person.userId),
      )
      .map((person) => ({ recipient: "user" as const, userId: person.userId, name: person.name })),
  ].filter((candidate) => candidate.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  // Under the name: how many people a team has, or the teams a person is in.
  const detail = (recipient: Recipient) => {
    if (recipient.recipient === "everyone")
      return plural(company.people.length, { one: "# person", other: "# people" });
    if (recipient.recipient === "team") {
      const count = company.teams.find((team) => team.id === recipient.teamId)?.memberIds.length;
      return plural(count ?? 0, { one: "# person", other: "# people" });
    }
    const person = company.people.find((row) => row.userId === recipient.userId);
    return (
      company.teams
        .filter((team) => person?.teamIds.includes(team.id))
        .map((team) => team.name)
        .join(", ") || t`No team`
    );
  };
  return (
    <KoalaAccessDialog
      title={t`Add team or person`}
      onClose={onClose}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={() => {
            if (selected.length) onNext(selected);
          }}
          busy={false}
          disabled={!selected.length}
          label={<Trans>Next</Trans>}
        />
      }
    >
      <KoalaAccessSearch label={t`Search teams and people`} value={query} onChange={setQuery} />
      {(["everyone", "team", "user"] as const).map((kind) => {
        const rows = candidates.filter((candidate) => candidate.recipient === kind);
        return rows.length ? (
          <div key={kind}>
            <h3 className="mb-1 text-body-sm font-medium text-muted-foreground">
              {kind === "everyone" ? (
                <Trans>Company</Trans>
              ) : kind === "team" ? (
                <Trans>Teams</Trans>
              ) : (
                <Trans>People</Trans>
              )}
            </h3>
            {rows.map((recipient) => (
              <KoalaAccessCheck
                key={recipientId(recipient)}
                checked={selected.some((row) => recipientId(row) === recipientId(recipient))}
                onChange={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, recipient]
                      : current.filter((row) => recipientId(row) !== recipientId(recipient)),
                  )
                }
              >
                <span className="flex items-center gap-3">
                  <KoalaAccessAvatar name={recipient.name} kind={kind} small />
                  <span className="min-w-0">
                    <span className="block font-medium">{recipient.name}</span>
                    <span className="block text-body-sm text-muted-foreground">
                      {detail(recipient)}
                    </span>
                  </span>
                </span>
              </KoalaAccessCheck>
            ))}
          </div>
        ) : null;
      })}
      {!candidates.length ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No teams or people match.</Trans>
        </p>
      ) : null}
    </KoalaAccessDialog>
  );
}

function recipientId(recipient: Recipient) {
  return recipient.recipient === "everyone"
    ? "everyone"
    : recipient.recipient === "team"
      ? `team:${recipient.teamId}`
      : `user:${recipient.userId}`;
}

function KoalaAccessGrantEditor({
  bot,
  company,
  recipients,
  grant,
  api,
  onChanged,
  onClose,
}: Omit<Props, "agent" | "onBack"> & {
  /** One row when changing an access; several when they were added together. */
  recipients: Recipient[];
  grant?: KoalaAccessGrant;
  onClose: () => void;
}) {
  const { t, i18n } = useLingui();
  const recipient = recipients[0]!;
  const names = new Intl.ListFormat(i18n?.locale || "en", { type: "conjunction" }).format(
    recipients.map((row) => row.name),
  );
  const [level, setLevel] = useState<KoalaAccessLevel | null>(grant?.level ?? null);
  const initialSelection = grant?.boundaryId
    ? { boundaryId: grant.boundaryId }
    : grant?.ownBoundaries
      ? { ownBoundaries: grant.ownBoundaries }
      : null;
  const [selection, setSelection] = useState<KoalaBoundarySelection | null>(initialSelection);
  const [editingBoundaries, setEditingBoundaries] = useState(false);
  const [newBoundaries, setNewBoundaries] = useState(false);
  const mutation = useKoalaAccessMutation();
  const selectedPreset =
    selection && "boundaryId" in selection
      ? company.boundaries.find((boundary) => boundary.id === selection.boundaryId)
      : undefined;
  const selectedBoundaries =
    selectedPreset?.boundaries ??
    (selection && "ownBoundaries" in selection
      ? selection.ownBoundaries
      : KOALA_DEFAULT_BOUNDARIES);
  const dirty =
    level !== grant?.level || JSON.stringify(selection) !== JSON.stringify(initialSelection);
  const save = () =>
    void mutation.run(async () => {
      if (!level || (level === "limited" && !selection)) return;
      try {
        for (const row of recipients)
          await api.grantSet({
            botId: bot.id,
            ...(row.recipient === "team"
              ? { recipient: row.recipient, teamId: row.teamId }
              : row.recipient === "user"
                ? { recipient: row.recipient, userId: row.userId }
                : { recipient: row.recipient }),
            level,
            ...(level === "limited" ? selection : {}),
          });
      } finally {
        // A failure part-way still shows the rows that were saved.
        await onChanged();
      }
      onClose();
    });
  if (editingBoundaries)
    return (
      <KoalaAccessBoundariesEditor
        initial={newBoundaries ? KOALA_DEFAULT_BOUNDARIES : selectedBoundaries}
        preset={newBoundaries ? undefined : selectedPreset}
        agentName={bot.name}
        recipientName={names}
        {...{ api, onChanged }}
        onClose={() => setEditingBoundaries(false)}
        onApply={(value) => {
          setSelection(value);
          setLevel("limited");
          setEditingBoundaries(false);
        }}
      />
    );
  return (
    <KoalaAccessDialog
      title={t`Access for ${names}`}
      onClose={onClose}
      {...mutation}
      footer={
        <KoalaAccessFooter
          onCancel={onClose}
          onSave={save}
          busy={mutation.busy}
          disabled={!dirty || !level || (level === "limited" && !selection)}
          hint={
            level === "limited" && !selection ? <Trans>Choose the boundaries first.</Trans> : null
          }
        />
      }
    >
      <KoalaAccessChoice
        name="agent-access-level"
        value="full"
        checked={level === "full"}
        onChange={() => setLevel("full")}
        title={<Trans>Full</Trans>}
        description={
          <Trans>
            Everything open: {bot.name} can act, and the person sees instructions, memory and
            activity.
          </Trans>
        }
      />
      <KoalaAccessChoice
        name="agent-access-level"
        value="limited"
        checked={level === "limited"}
        onChange={() => setLevel("limited")}
        title={<Trans>Limited</Trans>}
        description={<Trans>With the boundaries you choose below.</Trans>}
      />
      {level === "limited" ? (
        <div className="space-y-3 pl-4">
          {company.boundaries.map((preset) => (
            <div className="flex items-start gap-2" key={preset.id}>
              <label className="flex flex-1 cursor-pointer items-start gap-3">
                <input
                  className="mt-1 size-4 shrink-0 accent-foreground"
                  type="radio"
                  name="agent-boundaries"
                  checked={
                    selection !== null &&
                    "boundaryId" in selection &&
                    selection.boundaryId === preset.id
                  }
                  onChange={() => setSelection({ boundaryId: preset.id })}
                />
                <span>
                  <span className="block text-body font-medium">{preset.name}</span>
                  <span className="mt-1 block text-body-sm leading-relaxed text-muted-foreground">
                    <KoalaBoundarySummary boundaries={preset.boundaries} />
                  </span>
                </span>
              </label>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t`Edit ${preset.name}`}
                onClick={() => {
                  setSelection({ boundaryId: preset.id });
                  setNewBoundaries(false);
                  setEditingBoundaries(true);
                }}
              >
                <Pencil size={13} />
              </Button>
            </div>
          ))}
          {selection && "ownBoundaries" in selection ? (
            <div className="flex gap-2">
              <label className="flex flex-1 items-start gap-3">
                <input
                  type="radio"
                  name="agent-boundaries"
                  checked
                  readOnly
                  className="mt-1 size-4 accent-foreground"
                />
                <span>
                  <span className="block text-body font-medium">
                    <Trans>Own boundaries</Trans>
                  </span>
                  <span className="mt-1 block text-body-sm text-muted-foreground">
                    <KoalaBoundarySummary boundaries={selection.ownBoundaries} />
                  </span>
                </span>
              </label>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t`Edit own boundaries`}
                onClick={() => {
                  setNewBoundaries(false);
                  setEditingBoundaries(true);
                }}
              >
                <Pencil size={13} />
              </Button>
            </div>
          ) : null}
          <Button
            variant="ghost"
            className="px-0"
            onClick={() => {
              setNewBoundaries(true);
              setEditingBoundaries(true);
            }}
          >
            <Plus size={14} />
            <Trans>New boundaries</Trans>
          </Button>
        </div>
      ) : null}
      <KoalaAccessChoice
        name="agent-access-level"
        value="hidden"
        checked={level === "hidden"}
        onChange={() => setLevel("hidden")}
        title={<Trans>Hidden</Trans>}
        description={<Trans>Does not see {bot.name}, even in the list.</Trans>}
      />
      {grant ? (
        <div className="space-y-2">
          <button
            type="button"
            className="text-body underline underline-offset-4"
            disabled={mutation.busy}
            onClick={() =>
              void mutation.run(async () => {
                await api.grantRemove({ botId: bot.id, id: grant.id });
                await onChanged();
                onClose();
              })
            }
          >
            <Trans>Remove {recipient.name} from the list</Trans>
          </button>
          <p className="text-body-sm text-muted-foreground">
            {recipient.recipient === "user" ? (
              <Trans>Their team access, or company access, applies again.</Trans>
            ) : recipient.recipient === "team" ? (
              <Trans>
                Personal access still takes priority; otherwise company access applies again.
              </Trans>
            ) : (
              <Trans>Only people with personal or team access will see this agent.</Trans>
            )}
          </p>
        </div>
      ) : null}
    </KoalaAccessDialog>
  );
}
