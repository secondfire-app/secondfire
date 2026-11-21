/**
 * Koala fork, nome e ruolo (21/11/2026): the role of an agent, chosen among the common ones or
 * written. Used when an agent is made and on its card. The role is a grey label beside the name.
 */
import { useLingui } from "@lingui/react/macro";
import { KOALA_ROLE_CHOICES, KOALA_ROLE_MAX_LENGTH } from "@rakazo/contracts";
import { Input } from "@rakazo/ui-web";
import type { Ref } from "react";
import { useId } from "react";

export function KoalaRoleField({
  ref,
  value,
  onChange,
  disabled,
  maxLength = KOALA_ROLE_MAX_LENGTH,
}: {
  ref?: Ref<HTMLInputElement>;
  value: string;
  onChange: (role: string) => void;
  disabled?: boolean;
  maxLength?: number;
}) {
  const { t } = useLingui();
  const hint = useId();
  const current = value.trim().toLocaleLowerCase("it");
  return (
    <div data-koala-role-field="" className="flex flex-col gap-2">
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
        data-koala-role-choices=""
        className="flex flex-wrap justify-center gap-1.5"
      >
        {KOALA_ROLE_CHOICES.map((role) => (
          <button
            key={role}
            type="button"
            disabled={disabled}
            aria-pressed={current === role.toLocaleLowerCase("it")}
            onClick={() => onChange(role)}
            data-koala-role-choice=""
          >
            {role}
          </button>
        ))}
      </div>
    </div>
  );
}
