import { t } from "@lingui/core/macro";

/** Copy for auth failures whose upstream response has a message but no specific error code. */
export function translateKoalaAuthError(error: unknown): string | undefined {
  const message = error && typeof error === "object" && "message" in error ? error.message : error;
  if (message === "Browser sign-in required") return t`Open your browser to sign in`;
  if (message === "Invalid authorizationURL") return t`Invalid sign-in link. Try again.`;
  return undefined;
}
