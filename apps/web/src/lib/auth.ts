import { passkeyClient } from "@better-auth/passkey/client";
import { APP_LOCALE_HEADER } from "@rakazo/contracts";
import type { OrganizationClientOptions } from "better-auth/client/plugins";
import { emailOTPClient, organizationClient } from "better-auth/client/plugins";
import type { ReactAuthClient } from "better-auth/react";
import { createAuthClient } from "better-auth/react";
import { getExplicitUiLocale } from "./i18n";

export const authClient: ReactAuthClient<{
  // An uninstantiated generic resolves to `any`, which would erase every plugin's actions.
  plugins: [
    ReturnType<typeof organizationClient<OrganizationClientOptions>>,
    ReturnType<typeof emailOTPClient>,
    ReturnType<typeof passkeyClient>,
  ];
}> = createAuthClient({
  plugins: [organizationClient(), emailOTPClient(), passkeyClient()],
  fetchOptions: {
    onRequest(context: { headers: Headers }) {
      const explicit = getExplicitUiLocale();
      if (explicit) context.headers.set(APP_LOCALE_HEADER, explicit);
    },
  },
});
