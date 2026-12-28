import type { BillingProvider } from "@secondfire/adapter-kit";
import { BillingEmulator, configuredBillingProviders } from "@secondfire/adapters";
import { isLocalhostOrLoopbackIp } from "@secondfire/contracts";
import { requireBillingConfiguration } from "@secondfire/db";
import type { AppEnv } from "../env.js";

function localBillingProvider(env: AppEnv) {
  if (!env.billingEmulator) return undefined;
  if (!isLocalhostOrLoopbackIp(env.apiHost)) {
    throw new Error("BILLING_EMULATOR requires API_HOST to be a loopback host");
  }
  return new BillingEmulator({ modelCredits: true });
}

export function billingProviders(env: AppEnv, billingOverride?: BillingProvider) {
  const { stores, web } = configuredBillingProviders(env);
  const billingProvider = billingOverride ?? web ?? localBillingProvider(env);
  requireBillingConfiguration(Boolean(billingProvider || stores.length));
  return { stores, billingProvider };
}
