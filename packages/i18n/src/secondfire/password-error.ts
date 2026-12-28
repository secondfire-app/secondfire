import { t } from "@lingui/core/macro";
import { errorCode } from "@secondfire/core";

/** The server sends these two only in English; the code picks the reader's language. */
export function passwordErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return t`Invalid email or password`;
    case "INVALID_PASSWORD":
      return t`Invalid password`;
  }
}
