import type { PaymentWalletProvider, SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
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
    secretStore: Pick<SecretStore, "load">;
    paymentWallet?: PaymentWalletProvider | null;
  },
  run: { id: string; spaceId: string; userId: string; botId: string },
): Promise<{ commandEnvironment: Record<string, string>; redactions: string[] }> {
  const [
    { env: commandEnvironment, redactions: commandRedactions },
    loginPasswords,
    purchases,
    runLogins,
    runCodes,
  ] = await Promise.all([
    loadCommandVariables(deps.prisma, deps.secretStore, run),
    loadLoginPasswordRedactions(deps.prisma, deps.secretStore, run),
    deps.paymentWallet
      ? loadPurchaseRedactions({ prisma: deps.prisma, secretStore: deps.secretStore }, run)
      : [],
    loadRunLoginRedactions(deps.prisma, deps.secretStore, run, run.id),
    loadRunCodeRedactions(deps.prisma, deps.secretStore, run, run.id),
  ]);
  return {
    commandEnvironment,
    redactions: [...commandRedactions, ...loginPasswords, ...purchases, ...runLogins, ...runCodes],
  };
}
