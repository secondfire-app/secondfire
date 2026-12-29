import type { KeptModelSettings } from "@secondfire/adapters";
import {
  isChatGptPlanCredential,
  isChatGptSignInProvider,
  listPiCatalog,
  lockModelCredential,
  OPENAI_CHATGPT_PROVIDER_ID,
  parseModelSecret,
  readModelCredential,
  revokeChatGptPlanCredential,
  subscriptionSignInChoice,
} from "@secondfire/adapters";
import type { Actor, ModelCredential } from "@secondfire/contracts";
import type { Prisma } from "@secondfire/db";
import { isLockTimeout, withTransactionRetry } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import type { RouterDeps } from "../router.js";
import { prepareModelReconnectSettings } from "./model-credentials.js";

/** Older clients always sent the preset. Keep other selections and saved connections pinned. */
export function pickedSignInModel(
  input: { provider: string; modelId?: string; modelPicked?: boolean },
  reconnecting: boolean,
) {
  if (!input.modelId) return false;
  if (reconnecting) return true;
  return (
    input.modelPicked ??
    input.modelId !== subscriptionSignInChoice(input.provider, undefined, undefined).modelId
  );
}

export function signInResult(saved: ModelCredential, preset?: string): ModelCredential {
  if (
    saved.signInModelUnavailable ||
    !isChatGptSignInProvider(saved.provider) ||
    !saved.modelId ||
    preset === saved.modelId
  )
    return saved;
  const entry = listPiCatalog().find(
    (model) => model.provider === saved.provider && model.id === saved.modelId,
  );
  return entry ? { ...saved, signInModelLabel: entry.label } : saved;
}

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

/**
 * How long a disconnect waits for a refresh in progress, which holds its lock for one provider
 * request and the write after it.
 */
const REFRESH_WAIT_MS = 25_000;

/**
 * Ends a provider's sign-ins as their connections are deleted. A refresh replaces the token the
 * provider knows, so `read` first waits for one in progress, under the same lock, and the newest
 * token is the one ended. Locks come before any row, the order refreshes and settings saves use.
 */
export function endingSignIns(
  deps: Pick<RouterDeps, "prisma" | "secrets">,
  userId: string,
  provider: string,
  waitMs = REFRESH_WAIT_MS,
) {
  let saved: SavedSignIn[] = [];
  let waits = true;
  return {
    transaction: provider === OPENAI_CHATGPT_PROVIDER_ID ? { timeout: waitMs + 5_000 } : {},

    /** Runs the deleting transaction. A refresh that never ends must not keep anyone connected. */
    async remove(operation: () => Promise<void>): Promise<void> {
      const attempt = () =>
        withTransactionRetry(() => {
          saved = [];
          return operation();
        });
      try {
        await attempt();
      } catch (error) {
        if (!waits || !isLockTimeout(error)) throw error;
        waits = false;
        await attempt();
      }
    },

    /** Called in that transaction before it deletes anything. */
    async read(
      tx: Prisma.TransactionClient,
      credentials: { provider: string; secretId: string }[],
    ): Promise<void> {
      const ids = credentials
        .filter((row) => row.provider === OPENAI_CHATGPT_PROVIDER_ID)
        .map((row) => row.secretId)
        .sort();
      if (ids.length === 0) return;
      const deadline = Date.now() + waitMs;
      for (const id of waits ? ids : []) {
        const left = `${Math.max(1, deadline - Date.now())}ms`;
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${left}, true)`;
        await lockModelCredential(tx, id);
      }
      // A refresh saved during the wait makes the delete conflict, and the retry reads its token.
      saved = await tx.secret.findMany({
        where: { id: { in: ids }, userId, spaceId: null },
        select: { id: true, ciphertext: true },
      });
    },

    /**
     * Once they are deleted, ends them at the provider. True when one was not confirmed, so the
     * person knows to remove it in their account too.
     */
    async finish(): Promise<boolean> {
      const confirmed = await Promise.all(saved.map((secret) => endSignIn(deps, secret)));
      return confirmed.some((outcome) => outcome === false || (outcome === true && !waits));
    },
  };
}

/** Whether the provider confirmed it, or undefined when there was nothing to end. */
async function endSignIn(
  deps: Pick<RouterDeps, "prisma" | "secrets">,
  { id, ciphertext }: SavedSignIn,
): Promise<boolean | undefined> {
  // Another copy of the connection still uses it.
  if (await deps.prisma.secret.findUnique({ where: { id }, select: { id: true } })) return;
  const secret = await bestEffort(
    "read a disconnected sign-in",
    readModelCredential(deps.secrets, ciphertext, id, "connection").then(parseModelSecret),
  );
  if (secret?.kind === "oauth" && secret.reconnectRequired) return;
  if (secret?.kind !== "oauth" || !isChatGptPlanCredential(secret.credential)) return false;
  return revokeChatGptPlanCredential(secret.credential);
}
