import { ORPCError } from "@orpc/server";
import { koalaSearchMemory } from "@rakazo/adapters";
import {
  GUEST_ROLE,
  koalaMemoryAnswerEnabled,
  koalaMemoryAnswerMayManage,
  recordSecurityEvent,
  setKoalaMemoryAnswer,
} from "@rakazo/db";
import { koalaMemoryAskReply, koalaMemorySourceView } from "../koala-memory-ask-reply.js";
import type { RouterContext } from "./context.js";
import { asTenant } from "./context.js";

/**
 * Koala fork, memoria: ricerca unica e «Chiedi alla memoria» (23/11/2026), for people. The
 * same door as the «Memoria» page: a human session, the space of the memory, never a guest.
 * What is found is decided by the search itself, with the person's own permissions.
 */
const view = koalaMemorySourceView;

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
  const answerSwitch = async (actor: { spaceId: string; userId: string }, available: boolean) => ({
    available,
    enabled: available ? await koalaMemoryAnswerEnabled(deps.prisma, actor.spaceId) : false,
    canManage: available ? await koalaMemoryAnswerMayManage(deps.prisma, actor) : false,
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
      ask: memory.koalaMemory.ask.handler(({ context, input, signal }) =>
        koalaMemoryAskReply({
          search: context.search,
          actor: context.actor,
          question: input.question,
          enabled: () => koalaMemoryAnswerEnabled(deps.prisma, context.actor.spaceId),
          signal,
        }),
      ),
      answerSwitch: memory.koalaMemory.answerSwitch.handler(({ context }) =>
        answerSwitch(context.actor, Boolean(context.search.ask)),
      ),
      setAnswerSwitch: memory.koalaMemory.setAnswerSwitch.handler(async ({ context, input }) => {
        const actor = context.actor;
        if (!context.search.ask)
          throw new ORPCError("NOT_FOUND", { message: "Not available in this installation" });
        if (!(await koalaMemoryAnswerMayManage(deps.prisma, actor)))
          throw new ORPCError("FORBIDDEN", {
            message:
              "Solo il proprietario e gli amministratori possono cambiare la risposta scritta.",
          });
        const before = await koalaMemoryAnswerEnabled(deps.prisma, actor.spaceId);
        await setKoalaMemoryAnswer(deps.prisma, actor, input.enabled);
        if (before !== input.enabled)
          await recordSecurityEvent({
            type: input.enabled ? "koala.memory.answer.enabled" : "koala.memory.answer.disabled",
            userId: actor.userId,
            spaceId: actor.spaceId,
            metadata: { kind: "space" },
          });
        return answerSwitch(actor, true);
      }),
    },
  };
}
