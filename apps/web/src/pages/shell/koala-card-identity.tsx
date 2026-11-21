/**
 * Koala fork, nome e ruolo (21/11/2026), draft 4 approved by the owner: at the head of the
 * agent's card, the rows Nome, Ruolo and Team. The role is changed here, by who may change the
 * agent; an agent without a role shows «Aggiungi» and works as before.
 */
import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ChevronRight, IdCard, Tag, Users } from "lucide-react";
import { useState } from "react";
import { KoalaAccessDialog, useKoalaAccessMutation } from "../../components/koala-access-ui";
import { useKoalaAgentTeam } from "./koala-agent-role";
import { KoalaRoleField } from "./koala-role-field";

export function KoalaCardIdentity({
  bot,
  onRole,
}: {
  bot: Pick<Bot, "id" | "name" | "koalaRole">;
  onRole?: (role: string) => Promise<unknown>;
}) {
  const { t } = useLingui();
  const team = useKoalaAgentTeam(bot.id);
  const [editing, setEditing] = useState(false);
  const role = bot.koalaRole?.trim() ?? "";
  return (
    <div data-koala-card-group="" data-koala-card-identity="">
      <div data-koala-card-row="name" data-koala-card-row-static="">
        <IdCard aria-hidden="true" />
        <span data-koala-card-row-label="">{t`Name`}</span>
        <span data-koala-card-row-value="" dir="auto">
          {bot.name}
        </span>
      </div>
      {onRole ? (
        <button
          type="button"
          data-koala-card-row="role"
          data-koala-row="card"
          onClick={() => setEditing(true)}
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
      {editing && onRole ? (
        <KoalaRoleDialog role={role} onSave={onRole} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
}

function KoalaRoleDialog({
  role,
  onSave,
  onClose,
}: {
  role: string;
  onSave: (role: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState(role);
  const mutation = useKoalaAccessMutation();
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
                await onSave(value.trim());
                onClose();
              })
            }
          >
            {t`Save`}
          </Button>
        </>
      }
    >
      <KoalaRoleField value={value} onChange={setValue} disabled={mutation.busy} />
    </KoalaAccessDialog>
  );
}
