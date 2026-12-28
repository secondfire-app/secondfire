import { Trans } from "@lingui/react/macro";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@secondfire/core";
import { Input, Label } from "@secondfire/ui-web";
import { PageLoading } from "../../components/PageLoading";

export function SignInTitle({ passwordOnly }: { passwordOnly: boolean }) {
  if (!(import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT))
    return <Trans>Sign in to Rakazo</Trans>;
  return (
    <span className={passwordOnly ? "sr-only" : undefined}>
      <Trans>Sign in</Trans>
    </span>
  );
}

export function AuthLoading() {
  return (import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT) ? (
    <PageLoading />
  ) : (
    <div className="h-full bg-background" />
  );
}

export const fieldClass = "mt-2";

export function PasswordField({
  id,
  label,
  value,
  onChange,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`w-full ${className}`}>
      <Label htmlFor={id} className="text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        name={id}
        autoComplete="new-password"
        type="password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        size="xl"
        className={fieldClass}
      />
    </div>
  );
}
