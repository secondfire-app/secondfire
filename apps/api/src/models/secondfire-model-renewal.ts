import type { CodexLiveCatalog, parseModelSecret } from "@secondfire/adapters";
import { isChatGptSignInProvider, resolveCodexOAuthDefaultModel } from "@secondfire/adapters";
import type { Actor } from "@secondfire/contracts";
import type { RouterDeps } from "../router.js";

/** A renewed connection replaces its secret. Only a new connection chooses a model.
 * Check the account as usual, but never store a recommendation over a saved choice. */
export async function signInModel(
  deps: RouterDeps,
  actor: Actor,
  input: {
    provider: string;
    credentialId: string | null;
    modelPicked?: boolean;
    signal?: AbortSignal;
  },
  catalog: CodexLiveCatalog,
  secret: ReturnType<typeof parseModelSecret>,
  requested: string | null,
) {
  if (!isChatGptSignInProvider(input.provider) || secret.kind !== "oauth")
    return { modelId: requested, renewal: false, unavailable: false };
  const renewal = Boolean(input.credentialId);
  // A client may only know the first model still visible in its picker.
  const connection = input.credentialId
    ? await deps.prisma.userModelCredential.findFirst({
        where: { id: input.credentialId, userId: actor.userId },
        select: { userPreferences: { where: { userId: actor.userId }, select: { modelId: true } } },
      })
    : null;
  const saved = connection?.userPreferences?.[0]?.modelId ?? requested;
  const available = await resolveCodexOAuthDefaultModel(catalog, actor.userId, secret, saved, {
    signal: input.signal,
    modelPicked: !renewal && (input.modelPicked ?? true),
  });
  return {
    modelId: renewal ? saved : available,
    renewal,
    unavailable: renewal && Boolean(saved && available && saved !== available),
  };
}
