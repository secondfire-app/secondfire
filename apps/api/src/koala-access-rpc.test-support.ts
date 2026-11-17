import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor } from "@rakazo/contracts";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";
import { handleRpcError } from "./rpc-errors.js";

/** One RPC call answered as the running app answers it: the same router and the same error
 * translation `app.ts` installs. Original fixtures build a bare handler, where a hidden
 * agent surfaces as 500; people only ever meet the translated answer.
 */
export async function koalaCallAsApp(
  deps: RouterDeps,
  actor: Actor,
  path: string,
  json: Record<string, unknown>,
): Promise<Response> {
  const handler = new RPCHandler(createRouter(deps), {
    clientInterceptors: [onError((error, { path, signal }) => handleRpcError(error, path, signal))],
  });
  const { response } = await handler.handle(
    new Request(`http://127.0.0.1/rpc/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json }),
    }),
    { prefix: "/rpc", context: { actor } },
  );
  if (!response) throw new Error(`No RPC route answered ${path}`);
  return response;
}
