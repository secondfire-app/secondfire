import { ORPCError } from "@orpc/server";
import type { KoalaMemorySource } from "@rakazo/adapters";
import {
  KOALA_MEMORY_ASK_SOURCES,
  KOALA_MEMORY_NOT_FOUND,
  koalaAskMemory,
  koalaSearchMemory,
} from "@rakazo/adapters";
import type { KoalaMemorySourceView } from "@rakazo/contracts";
import { GUEST_ROLE } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterContext } from "./context.js";
import { asTenant } from "./context.js";

/**
 * Koala fork, memoria: ricerca unica e «Chiedi alla memoria» (23/11/2026), for people. The
 * same door as the «Memoria» page: a human session, the space of the memory, never a guest.
 * What is found is decided by the search itself, with the person's own permissions.
 */
const view = ({
  score: _score,
  later: _later,
  ...source
}: KoalaMemorySource): KoalaMemorySourceView => source;

export function koalaMemorySearchRoutes({ deps, os }: RouterContext) {
  const door = os.use(async ({ context, next }) => {
    const config = deps.env.memorySheets;
    if (!config) throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
    const actor = context.actor;
    // Agents have no human session: they reach the memory with their own tools.
    if (!actor || !context.sessionId) throw new ORPCError("UNAUTHORIZED");
    if (actor.spaceId !== config.spaceId) throw new ORPCError("FORBIDDEN");
    return asTenant(actor, async () => {
      const member = await deps.prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: config.spaceId, userId: actor.userId } },
        select: { role: true, member: { select: { role: true } } },
      });
      if (!member || member.role === GUEST_ROLE || member.member.role === GUEST_ROLE)
        throw new ORPCError("FORBIDDEN");
      return next({ context: { ...context, actor } });
    });
  });
  const memory = door.use(({ context, next }) => {
    const search = deps.memorySearch;
    if (!search) throw new ORPCError("NOT_FOUND", { message: "Memoria non trovata." });
    return next({ context: { ...context, search } });
  });
  return {
    koalaMemory: {
      status: door.koalaMemory.status.handler(() => ({ enabled: Boolean(deps.memorySearch) })),
      search: memory.koalaMemory.search.handler(async ({ context, input }) => {
        const result = await koalaSearchMemory(context.search.deps, context.actor, {
          query: input.query,
          deposit: input.deposit,
        });
        return { sources: result.sources.map(view), mode: result.mode };
      }),
      ask: memory.koalaMemory.ask.handler(async ({ context, input, signal }) => {
        const { deps: searchDeps, ask } = context.search;
        const actor = context.actor;
        // The agent is off unless the installation turned it on (koalaMemoryAskAgentOn): then
        // `ask` is absent and the reply is the list. On, it uses the person's own model, as in
        // their chats; none connected: the list, never an error.
        const model = ask
          ? await ask
              .resolveModel({ userId: actor.userId, spaceId: actor.spaceId })
              .catch((error: unknown) => {
                getLogger().info("chiedi alla memoria: no model for this person, list only", {
                  error,
                });
                return null;
              })
          : null;
        if (ask && model) {
          const reply = await koalaAskMemory(
            { ...searchDeps, runtime: ask.runtime, model },
            actor,
            input.question,
            { today: new Date().toISOString().slice(0, 10), signal },
          );
          if (!reply.error)
            return {
              kind: "risposta" as const,
              answer: reply.notFound ? KOALA_MEMORY_NOT_FOUND : reply.answer,
              notFound: reply.notFound,
              sources: reply.sources.map(view),
              superseded: reply.superseded.map(view),
              mode: reply.mode,
            };
          getLogger().warn("chiedi alla memoria: the agent could not answer, list instead", {
            error: reply.error,
          });
        }
        const list = await koalaSearchMemory(searchDeps, actor, {
          query: input.question,
          limit: KOALA_MEMORY_ASK_SOURCES,
        });
        return {
          kind: "elenco" as const,
          answer: null,
          notFound: false,
          sources: list.sources.map(view),
          superseded: [],
          mode: list.mode,
        };
      }),
    },
  };
}
