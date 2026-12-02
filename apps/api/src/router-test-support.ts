import type { InferRouterInitialContext } from "@orpc/server";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor, Bot } from "@rakazo/contracts";
import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { withModelRoles } from "../../../packages/adapters/src/models/model-roles.test-support.js";
import type { RouterDeps } from "./router.js";
import {
  createRouter as createRouterWith,
  enqueueBotIntroRun as enqueueBotIntroRunWith,
} from "./router.js";
import { handleRpcError } from "./rpc-errors.js";

export {
  mainRole,
  withModelRoles,
} from "../../../packages/adapters/src/models/model-roles.test-support.js";

/** Office administration and deployment ownership are separate in integration unit tests. */
export function officeManagersFixture(spaceId: string, ...admins: string[]) {
  const organizationId = `fixture-company-${spaceId}`;
  return {
    space: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === spaceId ? { organizationId } : null,
    },
    member: {
      findFirst: async ({ where }: { where: { userId: string; organizationId: string } }) =>
        where.organizationId === organizationId && admins.includes(where.userId)
          ? { role: "admin", spaceMemberships: [{ role: "member" }] }
          : null,
    },
  };
}

const withRoleDeps = (deps: RouterDeps) => {
  withModelRoles(deps.prisma);
  deps.prisma = withKoalaFullAccessFixture(deps.prisma);
  return deps;
};
export const createRouter = (deps: RouterDeps) => createRouterWith(withRoleDeps(deps));
/** A handler that answers errors as the app does, so a domain error keeps its own status. */
export const appHandler = (deps: RouterDeps) =>
  new RPCHandler(createRouter(deps), {
    clientInterceptors: [onError((error, { path }) => handleRpcError(error, path))],
  });
export const enqueueBotIntroRun = (deps: RouterDeps, ...rest: [Actor, Bot]) =>
  enqueueBotIntroRunWith(withRoleDeps(deps), ...rest);

export type RouterHandler = RPCHandler<InferRouterInitialContext<ReturnType<typeof createRouter>>>;

// Every path these tests call is routed, so a missing response is a broken test.
export async function handle(handler: RouterHandler, ...args: Parameters<RouterHandler["handle"]>) {
  const { response } = await handler.handle(...args);
  if (!response) throw new Error("no response");
  return response;
}
