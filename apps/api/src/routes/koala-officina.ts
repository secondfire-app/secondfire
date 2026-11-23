import { ORPCError } from "@orpc/server";
import {
  acknowledgeKoalaOfficina,
  createKoalaOfficinaTable,
  KoalaSharedChatRefusedError,
  koalaOfficinaAvailable,
  koalaOfficinaChat,
  koalaOfficinaPeople,
  koalaOfficinaPreviews,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";
import { koalaJohnnyFollowNote } from "./koala-johnny-follow.js";

const NOT_A_TABLE = { table: false, acknowledged: true };

/**
 * Koala fork, «Officina» (23/11/2026): the tables (the chats Johnny follows), the confirmation
 * «Ho capito» and «Nuovo tavolo». Only where Johnny is turned on (KOALA_JOHNNY_ENABLED) and has
 * an account in the space; elsewhere there are no tables and the section does not exist.
 */
export function koalaOfficinaRoutes({ authed, deps }: RouterContext) {
  const api = authed.koalaOfficina;
  // Read when a request comes, as the other Johnny routes do: some tests build the routes
  // without the settings.
  const on = () => deps.env.koalaJohnnyEnabled === true;
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  const off = () =>
    new ORPCError("NOT_FOUND", { message: "Johnny is not turned on in this installation." });
  return {
    koalaOfficina: {
      overview: api.overview.handler(async ({ context }) => {
        const actor = scope(context.actor);
        if (!on() || !(await koalaOfficinaAvailable(deps.prisma, actor.spaceId)))
          return { enabled: false, tables: [], canCreate: false, people: [] };
        return {
          enabled: true,
          tables: await koalaOfficinaPreviews(deps.prisma, actor),
          ...(await koalaOfficinaPeople(deps.prisma, actor)),
        };
      }),
      chat: api.chat.handler(async ({ context, input }) => {
        if (!on()) return NOT_A_TABLE;
        return koalaOfficinaChat(deps.prisma, scope(context.actor), input.threadId);
      }),
      acknowledge: api.acknowledge.handler(async ({ context, input }) => {
        if (!on()) throw off();
        return acknowledgeKoalaOfficina(deps.prisma, scope(context.actor), input.threadId);
      }),
      create: api.create.handler(async ({ context, input }) => {
        if (!on()) throw off();
        const actor = scope(context.actor);
        try {
          const created = await createKoalaOfficinaTable(deps.prisma, actor, input);
          await koalaJohnnyFollowNote(deps, actor.spaceId, created.threadId, created.botId, true);
          return created;
        } catch (error) {
          if (error instanceof KoalaSharedChatRefusedError)
            throw new ORPCError("BAD_REQUEST", {
              message: "Choose only people who can use this agent",
            });
          throw error;
        }
      }),
    },
  };
}
