import { ORPCError } from "@orpc/server";
import { createKoalaChatsService, KoalaChatAgentRefusedError } from "@rakazo/db";
import { windowCounter } from "../http/window-counter.js";
import type { RouterContext } from "./context.js";

export function koalaChatsRoutes({ authed, deps }: RouterContext) {
  const service = createKoalaChatsService(deps.prisma);
  const reads = windowCounter(60_000),
    writes = windowCounter(60_000);
  const readMethods = new Set(["list", "open", "sharing", "traces", "deleted", "guestNotices"]);
  const api = authed.use(async ({ context, path, next }) => {
    const read = readMethods.has(path.at(-1) ?? "");
    if ((read ? reads : writes)(context.actor.userId) > (read ? 300 : 60))
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Too many changes. Try again in a minute.",
      });
    return next();
  }).koalaChats;
  return {
    koalaChats: {
      guestNotices: api.guestNotices.handler(({ context }) => service.guestNotices(context.actor)),
      reinviteGuest: api.reinviteGuest.handler(({ context, input }) =>
        service.reinviteGuest(context.actor, input),
      ),
      list: api.list.handler(({ context, input }) => service.list(context.actor, input)),
      create: api.create.handler(({ context, input }) => service.create(context.actor, input)),
      rename: api.rename.handler(({ context, input }) => service.rename(context.actor, input)),
      open: api.open.handler(({ context, input }) => service.open(context.actor, input.threadId)),
      sharing: api.sharing.handler(({ context, input }) =>
        service.sharing(context.actor, input.threadId),
      ),
      setSharing: api.setSharing.handler(({ context, input }) =>
        service.setSharing(context.actor, input),
      ),
      // Koala fork, agenti nella chat: the same service as the agent's add_chat_agent tool.
      addAgent: api.addAgent.handler(async ({ context, input }) => {
        try {
          const added = await service.addAgent(context.actor, input);
          if (added.eventSeq !== null)
            await deps.events.notify(input.threadId, added.eventSeq).catch(() => undefined);
          return { added: added.added, name: added.name };
        } catch (error) {
          if (!(error instanceof KoalaChatAgentRefusedError)) throw error;
          throw new ORPCError("BAD_REQUEST", {
            message: "Everyone who sees this chat must be able to use the agent",
            data: { names: await service.namesOf(context.actor, error.userIds) },
          });
        }
      }),
      createTeamChat: api.createTeamChat.handler(({ context, input }) =>
        service.createTeamChat(context.actor, input),
      ),
      addTeam: api.addTeam.handler(async ({ context, input }) => {
        try {
          const added = await service.addTeam(context.actor, input);
          if (added.eventSeq !== null)
            await deps.events.notify(input.threadId, added.eventSeq).catch(() => undefined);
          return { added: added.added, name: added.name };
        } catch (error) {
          if (!(error instanceof KoalaChatAgentRefusedError)) throw error;
          throw new ORPCError("BAD_REQUEST", {
            message: "Everyone who sees this chat must be able to use the agent",
            data: { names: await service.namesOf(context.actor, error.userIds) },
          });
        }
      }),
      removeTeam: api.removeTeam.handler(async ({ context, input }) => {
        const removed = await service.removeTeam(context.actor, input);
        if (removed.eventSeq !== null)
          await deps.events.notify(input.threadId, removed.eventSeq).catch(() => undefined);
        return { removed: removed.removed };
      }),
      removeAgent: api.removeAgent.handler(async ({ context, input }) => {
        const removed = await service.removeAgent(context.actor, input);
        if (removed.eventSeq !== null)
          await deps.events.notify(input.threadId, removed.eventSeq).catch(() => undefined);
        return { removed: removed.removed };
      }),
      leave: api.leave.handler(({ context, input }) =>
        service.leave(context.actor, input.threadId),
      ),
      // Koala fork, chat nella barra (21/11/2026): pin, archive, move, delete and restore.
      place: api.place.handler(({ context, input }) => service.place(context.actor, input)),
      remove: api.remove.handler(({ context, input }) =>
        service.remove(context.actor, input.threadId),
      ),
      restore: api.restore.handler(({ context, input }) =>
        service.restore(context.actor, input.threadId),
      ),
      deleted: api.deleted.handler(({ context }) => service.deleted(context.actor)),
      traces: api.traces.handler(({ context, input }) =>
        service.traces(context.actor, input.threadId),
      ),
    },
  };
}
