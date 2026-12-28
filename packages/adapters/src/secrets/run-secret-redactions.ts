import type { PaymentWalletProvider, SecretStore } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { loadPurchaseRedactions } from "../payments/purchase-service.js";
import {
  loadCommandVariables,
  loadLoginPasswordRedactions,
  loadRunCodeRedactions,
  loadRunLoginRedactions,
} from "./bot-secrets.js";

export async function loadRunSecretRedactions(
  deps: {
    prisma: PrismaClient;
    secretStore: SecretStore;
    paymentWallet?: PaymentWalletProvider | null;
  },
  run: { id: string; spaceId: string; userId: string; botId: string },
  /** The vault the turn already resolved for this run, so it is read once. */
  scope: Parameters<typeof loadCommandVariables>[2] = run,
  /** A first turn has filled no login or code yet, so there is nothing to look up. */
  fresh = false,
): Promise<{ commandEnvironment: Record<string, string>; redactions: string[] }> {
  const [
    { env: commandEnvironment, redactions: commandRedactions },
    loginPasswords,
    purchases,
    runLogins,
    runCodes,
  ] = await Promise.all([
    loadCommandVariables(deps.prisma, deps.secretStore, scope),
    loadLoginPasswordRedactions(deps.prisma, deps.secretStore, scope),
    deps.paymentWallet
      ? loadPurchaseRedactions({ prisma: deps.prisma, secretStore: deps.secretStore }, run)
      : [],
    fresh ? [] : loadRunLoginRedactions(deps.prisma, deps.secretStore, run, run.id),
    fresh ? [] : loadRunCodeRedactions(deps.prisma, deps.secretStore, run, run.id),
  ]);
  return {
    commandEnvironment,
    redactions: [...commandRedactions, ...loginPasswords, ...purchases, ...runLogins, ...runCodes],
  };
}
