/**
 * Koala fork, nome e ruolo (21/11/2026): the role of an agent, chosen among the common ones or
 * written. Used when an agent is made and on its card. The role is a grey label beside the name.
 * Ruolo suggerito (22/11/2026), asked by the owner: at the top, «Suggeriti per questo agente»,
 * one to three roles read from what the agent is said to do; the part is not there when nothing
 * is found. Under it, the field to write a role and all the common ones, as before.
 */
import { useLingui } from "@lingui/react/macro";
import { KOALA_ROLE_CHOICES, KOALA_ROLE_MAX_LENGTH } from "@rakazo/contracts";
import { Input } from "@rakazo/ui-web";
import type { Ref } from "react";
import { useId } from "react";
import "./koala-agent-role.css";

export function KoalaRoleField({
  ref,
  value,
  onChange,
  disabled,
  maxLength = KOALA_ROLE_MAX_LENGTH,
  suggested = [],
}: {
  ref?: Ref<HTMLInputElement>;
  value: string;
  onChange: (role: string) => void;
  disabled?: boolean;
  maxLength?: number;
  /** Roles read from the agent's description and instructions (suggestKoalaRoles). */
  suggested?: readonly string[];
}) {
  const { t } = useLingui();
  const hint = useId();
  const current = value.trim().toLocaleLowerCase("it");
  const choice = (role: string, kind: "suggested" | "common") => (
    <button
      key={role}
      type="button"
      disabled={disabled}
      aria-pressed={current === role.toLocaleLowerCase("it")}
      onClick={() => onChange(role)}
      data-koala-choice=""
      data-koala-role-choice={kind}
    >
      {role}
    </button>
  );
  return (
    <div data-koala-role-field="" className="flex flex-col gap-2">
      {suggested.length ? (
        <>
          <p data-koala-choices-label="">{t`Suggested for this agent`}</p>
          {/* biome-ignore lint/a11y/useSemanticElements: a row of quick choices that fill the field. */}
          <div
            role="group"
            aria-label={t`Suggested for this agent`}
            data-koala-choices=""
            data-koala-role-suggested=""
          >
            {suggested.map((role) => choice(role, "suggested"))}
          </div>
        </>
      ) : null}
      <Input
        ref={ref}
        aria-label={t`Role`}
        aria-describedby={hint}
        placeholder={t`Role, for example Coordinator`}
        value={value}
        maxLength={maxLength}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
        data-koala-role-input=""
        className="text-center"
      />
      <p id={hint} className="sr-only">
        {t`Choose a role below or write your own.`}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of quick choices that fill the field. */}
      <div
        role="group"
        aria-label={t`Common roles`}
        data-koala-choices=""
        data-koala-role-choices=""
      >
        {KOALA_ROLE_CHOICES.map((role) => choice(role, "common"))}
      </div>
    </div>
  );
}
