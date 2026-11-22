/**
 * Koala fork, nome e ruolo (21/11/2026), draft 4 approved by the owner: at the head of the
 * agent's card, the rows Nome, Ruolo and Team. The role is changed here, by who may change the
 * agent; an agent without a role shows «Aggiungi» and works as before.
 * Nome dalla scheda e ruolo suggerito (22/11/2026), asked by the owner:
 * - the row «Nome» opens a sheet like the role's, with names to choose from;
 * - the sheet «Ruolo» proposes roles read from the agent's description and instructions;
 * - when the role is chosen or changed, the sheet also offers a name, which the person may leave.
 */
import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { suggestKoalaRoles } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ChevronRight, IdCard, Tag, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { KoalaAccessDialog, useKoalaAccessMutation } from "../../components/koala-access-ui";
import { useKoalaAgentTeam } from "./koala-agent-role";
import { useKoalaNameIdeas, useKoalaTakenNamesRefresh } from "./koala-name-ideas";
import { KoalaNameChoices, KoalaNameDialog } from "./koala-name-sheet";
import { KoalaRoleField } from "./koala-role-field";

/** How many names the role sheet offers beside a new role. */
const ROLE_NAMES = 2;

export type KoalaCardIdentityBot = Pick<Bot, "id" | "name" | "koalaRole"> &
  Partial<Pick<Bot, "description" | "instructions">>;

export function KoalaCardIdentity({
  bot,
  onRole,
  onName,
}: {
  bot: KoalaCardIdentityBot;
  onRole?: (role: string) => Promise<unknown>;
  /** Changes the agent's name from its row, for who may change the agent. */
  onName?: (name: string) => Promise<unknown>;
}) {
  const { t } = useLingui();
  const team = useKoalaAgentTeam(bot.id);
  const [editing, setEditing] = useState<"name" | "role" | null>(null);
  const role = bot.koalaRole?.trim() ?? "";
  return (
    <div data-koala-card-group="" data-koala-card-identity="">
      {onName ? (
        <button
          type="button"
          data-koala-card-row="name"
          data-koala-row="card"
          onClick={() => setEditing("name")}
        >
          <IdCard aria-hidden="true" />
          <span data-koala-card-row-label="">{t`Name`}</span>
          <span data-koala-card-row-value="" dir="auto">
            {bot.name}
          </span>
          <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
        </button>
      ) : (
        <div data-koala-card-row="name" data-koala-card-row-static="">
          <IdCard aria-hidden="true" />
          <span data-koala-card-row-label="">{t`Name`}</span>
          <span data-koala-card-row-value="" dir="auto">
            {bot.name}
          </span>
        </div>
      )}
      {onRole ? (
        <button
          type="button"
          data-koala-card-row="role"
          data-koala-row="card"
          onClick={() => setEditing("role")}
        >
          <Tag aria-hidden="true" />
          <span data-koala-card-row-label="">{t`Role`}</span>
          <span data-koala-card-row-value="" dir="auto">
            {role || t`Add`}
          </span>
          <ChevronRight aria-hidden="true" data-koala-card-row-arrow="" />
        </button>
      ) : role ? (
        <div data-koala-card-row="role" data-koala-card-row-static="">
          <Tag aria-hidden="true" />
          <span data-koala-card-row-label="">{t`Role`}</span>
          <span data-koala-card-row-value="" dir="auto">
            {role}
          </span>
        </div>
      ) : null}
      {team ? (
        <div data-koala-card-row="team" data-koala-card-row-static="">
          <Users aria-hidden="true" />
          <span data-koala-card-row-label="">{t({ message: "Team", context: "agent team" })}</span>
          <span data-koala-card-row-value="" dir="auto">
            {team.name}
          </span>
        </div>
      ) : null}
      {editing === "name" && onName ? (
        <KoalaNameDialog bot={bot} onSave={onName} onClose={() => setEditing(null)} />
      ) : null}
      {editing === "role" && onRole ? (
        <KoalaRoleDialog
          bot={bot}
          role={role}
          onSave={onRole}
          onName={onName}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function KoalaRoleDialog({
  bot,
  role,
  onSave,
  onName,
  onClose,
}: {
  bot: KoalaCardIdentityBot;
  role: string;
  onSave: (role: string) => Promise<unknown>;
  onName?: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState(role);
  const [picked, setPicked] = useState("");
  const mutation = useKoalaAccessMutation();
  const refresh = useKoalaTakenNamesRefresh();
  const { id, name, description, instructions } = bot;
  // Read once for the sheet: the proposals do not move while the person writes a role.
  const suggested = useMemo(
    () => suggestKoalaRoles({ name, description, instructions, current: role }),
    [name, description, instructions, role],
  );
  const next = value.trim();
  // A name is offered once the role is chosen or changed, never for a role only taken away.
  const offersName = Boolean(onName) && next !== "" && next !== role;
  const ideas = useKoalaNameIdeas({ seed: `${id}:role`, role: next, count: ROLE_NAMES });
  const chosen = offersName && ideas.names.includes(picked) ? picked : "";
  return (
    <KoalaAccessDialog
      touchRows
      title={t`Role`}
      onClose={onClose}
      busy={mutation.busy}
      error={mutation.error}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t`Cancel`}
          </Button>
          <Button
            data-koala-role-save=""
            disabled={mutation.busy}
            onClick={() =>
              void mutation.run(async () => {
                await onSave(next);
                if (chosen && onName) {
                  await onName(chosen);
                  void refresh();
                }
                onClose();
              })
            }
          >
            {t`Save`}
          </Button>
        </>
      }
    >
      <KoalaRoleField
        value={value}
        onChange={setValue}
        disabled={mutation.busy}
        suggested={suggested}
      />
      {offersName && ideas.names.length ? (
        <div data-koala-role-name-offer="">
          <p data-koala-choices-label="">{t`Want a name too?`}</p>
          <KoalaNameChoices
            names={ideas.names}
            value={chosen}
            // A second touch on the chosen name leaves the agent's name as it is.
            onPick={(idea) => setPicked(idea === chosen ? "" : idea)}
            label={t`Want a name too?`}
            disabled={mutation.busy}
          />
        </div>
      ) : null}
    </KoalaAccessDialog>
  );
}
