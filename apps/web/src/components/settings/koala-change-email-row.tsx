import { Trans, useLingui } from "@lingui/react/macro";
import { IDENTITY_CONFIRMATION_REQUIRED, isIdentityConfirmationRequired } from "@rakazo/contracts";
import { errorCode } from "@rakazo/core";
import { Button, Field, FieldError, FieldLabel, FormActions, Input, toast } from "@rakazo/ui-web";
import { useEffect, useId, useState } from "react";
import { authClient } from "../../lib/auth/auth";
import { useWebAliasRestricted } from "../../lib/auth/koala-web-alias-ui";
import { useSave } from "../../lib/query/query";
import { authErrorText } from "../../lib/query/user-error";
import { useIdentityConfirmation } from "../account/ConfirmIdentityDialog";
import { SettingsRow } from "./SettingsRows";

const REDIRECT_ERROR_CODES = new Set([
  "TOKEN_EXPIRED",
  "INVALID_TOKEN",
  "INVALID_USER",
  "EMAIL_ALREADY_EXISTS",
]);

function readEmailChangeRedirectError(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("error");
  if (!code || !REDIRECT_ERROR_CODES.has(code)) return null;
  params.delete("error");
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return code;
}

/**
 * Canonical-only Account setting for changing the signed-in user's email address via
 * Better Auth's verified change-email flow with server-enforced recent identity confirmation.
 */
export function KoalaChangeEmailRow({
  email,
  enabled,
}: {
  email?: string | null;
  enabled: boolean;
}) {
  const { t } = useLingui();
  const webAliasRestricted = useWebAliasRestricted();
  const { withIdentityConfirmation, identityDialog } = useIdentityConfirmation();
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const inputId = useId();

  function emailChangeErrorText(error: unknown): string {
    const code = errorCode(error);
    if (code === "SAME_EMAIL") return t`Enter a different email address`;
    if (code === "CHANGE_EMAIL_DISABLED") return t`Email change is not enabled on this server`;
    if (code === "INVALID_CALLBACK_URL") return t`Could not verify the return address`;
    if (code === "TOKEN_EXPIRED") return t`This verification link expired. Request a new one.`;
    if (code === "INVALID_TOKEN") return t`This verification link is no longer valid.`;
    if (code === "INVALID_USER")
      return t`Sign in with the account that requested this email change.`;
    if (code === "EMAIL_ALREADY_EXISTS") return t`This email address is not available`;
    return authErrorText(error, t`Could not start email change`);
  }

  useEffect(() => {
    const code = readEmailChangeRedirectError();
    if (code) setRedirectError(emailChangeErrorText({ code }));
  }, []);

  const change = useSave({
    save: async (targetEmail: string) => {
      const callbackURL = new URL("/?settings=general", window.location.origin).href;
      await withIdentityConfirmation(async () => {
        const result = await authClient
          .changeEmail({ newEmail: targetEmail, callbackURL })
          .catch(() => {
            throw new Error(t`Could not reach the server`);
          });
        if (result.error) {
          if (errorCode(result.error) === IDENTITY_CONFIRMATION_REQUIRED) {
            throw Object.assign(new Error(t`Confirm it's you`), {
              code: IDENTITY_CONFIRMATION_REQUIRED,
            });
          }
          throw new Error(emailChangeErrorText(result.error));
        }
      });
      return targetEmail;
    },
    onSaved: (targetEmail) => {
      setNewEmail("");
      setOpen(false);
      setRedirectError(null);
      setPendingEmail(targetEmail);
      toast.success(t`Verification link sent`);
    },
  });

  if (webAliasRestricted || !enabled) return null;

  const trimmed = newEmail.trim();
  const pending = change.pending;
  const shownError =
    change.error && !isIdentityConfirmationRequired(change.error)
      ? change.error.message
      : redirectError;

  function close() {
    setOpen(false);
    setNewEmail("");
    change.reset();
  }

  function submit() {
    if (pending || !trimmed) return;
    setRedirectError(null);
    change.reset();
    change.run(trimmed);
  }

  return (
    <>
      <SettingsRow
        label={<Trans>Email</Trans>}
        description={
          pendingEmail ? (
            <Trans>
              Verification link sent to {pendingEmail}. Your current email stays active until you
              confirm.
            </Trans>
          ) : (
            (email ?? undefined)
          )
        }
        control={
          open ? null : (
            <Button
              variant="secondary"
              size="sm"
              data-testid="change-email-button"
              onClick={() => {
                setRedirectError(null);
                change.reset();
                setOpen(true);
              }}
            >
              <Trans>Change email</Trans>
            </Button>
          )
        }
      >
        {open ? (
          <form
            className="mt-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !pending) {
                event.stopPropagation();
                close();
              }
            }}
          >
            <Field>
              <FieldLabel htmlFor={inputId}>
                <Trans>New email</Trans>
              </FieldLabel>
              <Input
                id={inputId}
                type="email"
                autoComplete="email"
                autoFocus
                maxLength={254}
                value={newEmail}
                disabled={pending}
                onChange={(event) => {
                  setNewEmail(event.target.value);
                  setRedirectError(null);
                  change.reset();
                }}
              />
              {shownError ? <FieldError>{shownError}</FieldError> : null}
            </Field>
            <FormActions className="mt-4">
              <Button type="button" variant="ghost" disabled={pending} onClick={close}>
                <Trans>Cancel</Trans>
              </Button>
              <Button type="submit" disabled={pending || !trimmed}>
                {pending ? <Trans>Sending…</Trans> : <Trans>Send verification link</Trans>}
              </Button>
            </FormActions>
          </form>
        ) : shownError ? (
          <FieldError className="mt-2">{shownError}</FieldError>
        ) : null}
      </SettingsRow>
      {identityDialog}
    </>
  );
}
