import type { TransactionalEmailProvider } from "@secondfire/adapter-kit";
import type { Auth } from "@secondfire/auth";
import { MOBILE_PASSKEY_SIGN_IN_PATH, publicSignInProviders } from "@secondfire/auth";
import type { AuthCapabilities } from "@secondfire/contracts";
import type { Db } from "@secondfire/db";
import {
  currentWebAliasAccess,
  currentWebAliasTransitionOrigin,
  webAliasAuthCapabilities,
} from "@secondfire/secondfire/web-alias-access"; // SECONDFIRE: web-alias-access
import type { Hono } from "hono";
import type { BillingService } from "../billing/billing.js";
import type { AppEnv } from "../env.js";
import { nativePasskeys } from "../http/app-association.js";
import { mountFirstAccount } from "./first-account.js";
import { cacheFirstAccountAvailability, firstAccountAvailable } from "./first-account-link.js";

/** `GET /api/auth/capabilities`: the sign-in options this deployment offers. */
export function mountAuthCapabilities(
  app: Hono,
  {
    env,
    auth,
    email,
    billing,
    prisma,
  }: {
    env: AppEnv;
    auth: Auth;
    email: TransactionalEmailProvider | undefined;
    billing: BillingService | undefined;
    prisma: Db;
  },
) {
  const setupAvailability = cacheFirstAccountAvailability(() => firstAccountAvailable(prisma));
  app.get("/api/auth/capabilities", async (c) => {
    const registrationOpen = !env.firstAccountSetup && auth.registrationOpen(c.req.raw.headers);
    // SECONDFIRE: web-alias-access
    const webAlias = currentWebAliasAccess();
    const resetOrigin = webAlias
      ? webAlias.origin
      : (currentWebAliasTransitionOrigin() ?? env.webOrigin);
    const capabilities: AuthCapabilities = {
      sso: env.oidc
        ? { name: env.oidc.name, availability: auth.ssoAvailability() ?? "checking" }
        : null,
      providers: publicSignInProviders(env.social, env.oidc),
      passwordAuth: env.passwordAuth !== false,
      passwordReset: env.passwordAuth !== false && Boolean(email),
      resetUrl:
        env.passwordAuth !== false && email ? new URL("/reset-password", resetOrigin).href : null, // SECONDFIRE: web-alias-access
      emailCode: auth.emailCodeSignIn,
      phonePairing:
        env.passwordAuth !== false && env.desktopPhonePairing === true ? true : undefined,
      // Desktop admission can vary by request. Other deployments only need to signal closure.
      registrationOpen: env.desktopStackToken || !registrationOpen ? registrationOpen : undefined,
      firstAccountSetup: env.firstAccountSetup ? await setupAvailability.read() : undefined,
      billing: Boolean(billing),
      passkeyRpId: auth.passkeyRpId,
      nativePasskeys: nativePasskeys(env, auth.passkeyRpId),
      passkeySignInUrl: auth.passkeyRpId
        ? new URL(MOBILE_PASSKEY_SIGN_IN_PATH, env.webOrigin).href
        : null,
      crispWebsiteId: billing ? (env.crispWebsiteId ?? null) : null,
      demoAccount: env.demoAccount ?? null,
    };
    // SECONDFIRE: web-alias-access
    return c.json(webAlias ? webAliasAuthCapabilities(capabilities, webAlias) : capabilities);
  });
  mountFirstAccount(app, { env, auth, prisma, onSetupClosed: setupAvailability.close });
}
