import type { KeptModelSettings } from "@rakazo/adapters";
import {
  isChatGptPlanCredential,
  OPENAI_CHATGPT_PROVIDER_ID,
  parseModelSecret,
  readModelCredential,
  revokeChatGptPlanCredential,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { Prisma } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";
import { prepareModelReconnectSettings } from "./model-credentials.js";

type SavedSignIn = { id: string; ciphertext: string };

/** The registration a connection's last sign-in used, for the next one to reuse. */
export async function signInAgain(
  deps: RouterDeps,
  actor: Actor,
  credential: { provider: string; secretId: string } | null,
) {
  if (credential?.provider !== OPENAI_CHATGPT_PROVIDER_ID) return undefined;
  const saved = await prepareModelReconnectSettings(deps, actor, credential);
  const settings: KeptModelSettings = saved.settings;
  return settings.signInAgain;
}

/** Read inside the transaction that deletes them, so a refresh cannot leave a newer one behind. */
export async function savedSignIns(
  tx: Prisma.TransactionClient,
  userId: string,
  credentials: { provider: string; secretId: string }[],
): Promise<SavedSignIn[]> {
  const ids = credentials
    .filter((row) => row.provider === OPENAI_CHATGPT_PROVIDER_ID)
    .map((row) => row.secretId);
  if (ids.length === 0) return [];
  return tx.secret.findMany({
    where: { id: { in: ids }, userId, spaceId: null },
    select: { id: true, ciphertext: true },
  });
}

/**
 * Ends deleted sign-ins at the provider, where it offers that. True when one was not confirmed,
 * so the person knows to remove it in their account too.
 */
export async function endSignIns(deps: RouterDeps, deleted: SavedSignIn[]): Promise<boolean> {
  const confirmed = await Promise.all(
    deleted.map(async ({ id, ciphertext }) => {
      const secret = await bestEffort(
        "read a disconnected sign-in",
        readModelCredential(deps.secrets, ciphertext, id, "connection").then(parseModelSecret),
      );
      if (secret?.kind !== "oauth" || secret.reconnectRequired) return true;
      if (!isChatGptPlanCredential(secret.credential)) return true;
      // Another copy of the connection still uses it.
      if (await deps.prisma.secret.findUnique({ where: { id }, select: { id: true } })) return true;
      return revokeChatGptPlanCredential(secret.credential);
    }),
  );
  return confirmed.includes(false);
}
