import { Trans, useLingui } from "@lingui/react/macro";
import { LogoAvatar } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { authClient } from "../../lib/auth/auth";
import { rpc } from "../../lib/query/rpc";
import "./consultant.css";

export function ConsultantInvitePage() {
  const { t } = useLingui();
  const token = window.location.pathname.split("/").at(-1) ?? "";
  const preview = useQuery({
    queryKey: ["consultant-invite", token],
    queryFn: () => rpc.consultant.previewInvite({ token }),
    retry: false,
  });
  const session = authClient.useSession();
  const [mode, setMode] = useState<"create" | "login">("create");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    const data = new FormData(form);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    try {
      if (session.data?.user) await rpc.consultant.acceptInvite({ token });
      else {
        if (mode === "create") {
          const response = await fetch("/api/consultant/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              token,
              email,
              password,
              name: data.get("name"),
              firm: data.get("firm"),
              profession: data.get("profession"),
            }),
          });
          if (!response.ok) {
            const result = await response.json();
            throw new Error(result.error);
          }
        }
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(t`Invalid email or password.`);
        if (mode === "login") await rpc.consultant.acceptInvite({ token });
      }
      window.location.href = "/app";
    } catch (error) {
      setError(error instanceof Error ? error.message : t`Could not accept the invitation.`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="consultant-invite">
      <LogoAvatar size={48} motion={false} />
      <h1>
        <Trans>Consultant invitation</Trans>
      </h1>
      {preview.isError ? (
        <p role="alert">
          <Trans>This invitation has expired, has already been used or was cancelled.</Trans>
        </p>
      ) : preview.data ? (
        <>
          <p>{t`${preview.data.name} invites you to read and comment on shared documents.`}</p>
          <p className="consultant-muted">
            <Trans>Free access. You only see documents shared with you.</Trans>
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit(event.currentTarget);
            }}
          >
            {!session.data?.user ? (
              <>
                {mode === "create" ? (
                  <>
                    <label>
                      <Trans>Full name</Trans>
                      <input name="name" required maxLength={100} autoComplete="name" />
                    </label>
                    <label>
                      <Trans>Firm</Trans>
                      <input name="firm" maxLength={100} />
                    </label>
                    <label>
                      <Trans>Profession</Trans>
                      <input name="profession" maxLength={100} />
                    </label>
                  </>
                ) : null}
                <label>
                  <Trans>Email</Trans>
                  <input name="email" type="email" required autoComplete="email" />
                </label>
                <label>
                  <Trans>Password</Trans>
                  <input
                    name="password"
                    type="password"
                    minLength={8}
                    maxLength={128}
                    required
                    autoComplete={mode === "create" ? "new-password" : "current-password"}
                  />
                </label>
              </>
            ) : (
              <p>{session.data.user.name}</p>
            )}
            {error ? <p role="alert">{error}</p> : null}
            <button className="consultant-primary" disabled={busy} type="submit">
              {session.data?.user
                ? t`Accept invitation`
                : mode === "create"
                  ? t`Create consultant account`
                  : t`Sign in and accept`}
            </button>
          </form>
          {!session.data?.user ? (
            <button
              type="button"
              onClick={() => {
                setMode(mode === "create" ? "login" : "create");
                setError("");
              }}
            >
              {mode === "create"
                ? t`Already have a consultant account? Sign in`
                : t`Create a consultant account`}
            </button>
          ) : (
            <button type="button" onClick={() => void authClient.signOut()}>
              <Trans>Sign out and use another account</Trans>
            </button>
          )}
        </>
      ) : (
        <p>
          <Trans>Loading…</Trans>
        </p>
      )}
    </main>
  );
}
