import { Trans } from "@lingui/react/macro";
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
