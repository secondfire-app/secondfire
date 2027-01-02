import type { ModelOAuthBegin } from "@secondfire/contracts";
import { waitForModelOAuthCompletion } from "@secondfire/core";
import type { RpcClient } from "../query/rpc";
import { rpc } from "../query/rpc";

export type { ModelCatalogEntry, ModelCredential, ModelOAuthBegin } from "@secondfire/contracts";
export { cancelModelOAuthAttempt, finishModelOAuthAttempt } from "@secondfire/core";

/** `client` must be the one that began the sign-in: the login belongs to its space. */
export async function waitForModelOAuth(
  {
    loginId,
    expiresInSeconds,
    mode,
  }: Pick<ModelOAuthBegin, "loginId" | "expiresInSeconds"> & { mode?: ModelOAuthBegin["mode"] },
  signal?: AbortSignal,
  client: RpcClient = rpc,
) {
  return waitForModelOAuthCompletion(() => client.models.completeOAuth({ loginId }, { signal }), {
    expiresInSeconds,
    mode,
    signal,
  });
}
