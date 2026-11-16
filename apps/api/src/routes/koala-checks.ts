import { ORPCError } from "@orpc/server";
import type { KoalaChecks } from "@rakazo/adapters";
import { KoalaCheckError } from "@rakazo/adapters";
import type { RouterContext } from "./context.js";

/** Koala fork: the space always comes from the session; the client never names it. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof KoalaCheckError)
      throw new ORPCError(error.code, {
        message: error.message,
        ...(error.reason ? { data: { reason: error.reason } } : {}),
      });
    throw error;
  }
}

export function koalaChecksRoutes({ authed, deps }: RouterContext) {
  const service = (): KoalaChecks => {
    if (!deps.koalaChecks) throw new ORPCError("NOT_FOUND");
    return deps.koalaChecks;
  };
  return {
    koalaChecks: {
      list: authed.koalaChecks.list.handler(({ context, input }) =>
        guarded(() => service().list(context.actor, input.botId)),
      ),
      create: authed.koalaChecks.create.handler(({ context, input }) =>
        guarded(() => service().create(context.actor, input)),
      ),
      update: authed.koalaChecks.update.handler(({ context, input }) =>
        guarded(() => service().update(context.actor, input)),
      ),
      remove: authed.koalaChecks.remove.handler(({ context, input }) =>
        guarded(() => service().remove(context.actor, input.checkId)),
      ),
      run: authed.koalaChecks.run.handler(({ context, input }) =>
        guarded(() => service().run(context.actor, input.checkId)),
      ),
      runAll: authed.koalaChecks.runAll.handler(({ context, input }) =>
        guarded(() => service().runAll(context.actor, input.botId)),
      ),
      stopAll: authed.koalaChecks.stopAll.handler(({ context, input }) =>
        guarded(() => service().stopAll(context.actor, input.botId)),
      ),
      summary: authed.koalaChecks.summary.handler(({ context, input }) =>
        guarded(() => service().summary(context.actor, input.botId)),
      ),
      draft: authed.koalaChecks.draft.handler(({ context, input }) =>
        guarded(() => service().draft(context.actor, input.messageId)),
      ),
      result: authed.koalaChecks.result.handler(({ context, input }) =>
        guarded(() => service().result(context.actor, input.checkId)),
      ),
    },
  };
}
