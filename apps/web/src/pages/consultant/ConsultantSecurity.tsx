import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { authClient } from "../../lib/auth/auth";

/** Only the two self-service auth actions admitted by the consultant boundary. */
export function ConsultantSecurity() {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function perform(
    work: () => Promise<{ error?: { message?: string } | null }>,
    success: string,
  ) {
    setBusy(true);
    setMessage("");
    try {
      const result = await work();
      setMessage(result.error ? (result.error.message ?? t`Could not reach the server`) : success);
    } catch {
      setMessage(t`Could not reach the server`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="consultant-security">
      <h2>
        <Trans>Security</Trans>
      </h2>
      <button
        type="button"
        className="consultant-security-action"
        disabled={busy}
        onClick={() =>
          void perform(() => authClient.revokeOtherSessions(), t`Other sessions signed out`)
        }
      >
        <Trans>Sign out other sessions</Trans>
      </button>
      <details className="consultant-password-change">
        <summary>
          <ChevronRight size={14} className="consultant-password-chevron" aria-hidden="true" />
          <Trans>Change password</Trans>
        </summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const currentPassword = String(data.get("currentPassword")),
              newPassword = String(data.get("newPassword"));
            if (newPassword !== data.get("confirmation")) {
              setMessage(t`Passwords do not match`);
              return;
            }
            void perform(async () => {
              const result = await authClient.changePassword({
                currentPassword,
                newPassword,
                revokeOtherSessions: true,
              });
              if (!result.error) form.reset();
              return result;
            }, t`Password changed`);
          }}
        >
          <label>
            <Trans>Current password</Trans>
            <input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              disabled={busy}
            />
          </label>
          <label>
            <Trans>New password</Trans>
            <input
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              disabled={busy}
            />
          </label>
          <label>
            <Trans>Confirm new password</Trans>
            <input
              name="confirmation"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              disabled={busy}
            />
          </label>
          <button className="consultant-primary" type="submit" disabled={busy}>
            <Trans>Change password</Trans>
          </button>
        </form>
      </details>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
