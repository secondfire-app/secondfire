import { ORPCError } from "@orpc/server";
import {
  createKoalaAgentTeamsService,
  createKoalaChatsService,
  KoalaTeamRefusedError,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, team (21/11/2026): teams of agents, from the app's Team page. */
export function koalaTeamsRoutes({ authed, deps }: RouterContext) {
  const teams = createKoalaAgentTeamsService(deps.prisma);
  const chats = createKoalaChatsService(deps.prisma);
  const api = authed.koalaTeams;
  return {
    koalaTeams: {
      list: api.list.handler(({ context }) => teams.list(context.actor)),
      create: api.create.handler(({ context, input }) => teams.create(context.actor, input)),
      update: api.update.handler(async ({ context, input }) => {
        try {
          return await teams.update(context.actor, input);
        } catch (error) {
          if (!(error instanceof KoalaTeamRefusedError)) throw error;
          throw new ORPCError("BAD_REQUEST", {
            message: "Everyone who sees the team's chats must be able to use its agents",
            data: { names: await chats.namesOf(context.actor, error.userIds) },
          });
        }
      }),
      remove: api.remove.handler(({ context, input }) => teams.remove(context.actor, input.teamId)),
    },
  };
}
