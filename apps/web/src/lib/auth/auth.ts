import { passkeyClient } from "@better-auth/passkey/client";
import { APP_LOCALE_HEADER, SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";
import { rememberSignupAttribution } from "@rakazo/core/signup-attribution";
import type { OrganizationClientOptions } from "better-auth/client/plugins";
import { emailOTPClient, organizationClient } from "better-auth/client/plugins";
import type { ReactAuthClient } from "better-auth/react";
import { createAuthClient } from "better-auth/react";
import { desktopBridge } from "../platform/desktop";
import { getExplicitUiLocale } from "../locale/i18n";

const signupSurface = desktopBridge() ? "desktop" : "web";
if (typeof window !== "undefined") rememberSignupAttribution(window);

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
    headers: { [SIGNUP_SURFACE_HEADER]: signupSurface },
    onRequest(context: { headers: Headers }) {
      const explicit = getExplicitUiLocale();
      if (explicit) context.headers.set(APP_LOCALE_HEADER, explicit);
    },
  },
});
