import { ORPCError } from "@orpc/server";
import { createKoalaAccessService } from "@rakazo/db";
import { windowCounter } from "../http/window-counter.js";
import type { RouterContext } from "./context.js";

export function koalaAccessRoutes({ authed, deps }: RouterContext) {
  const service = createKoalaAccessService(deps.prisma);
  const reads = windowCounter(60_000),
    writes = windowCounter(60_000);
  const readMethods = new Set(["me", "company", "agent", "team", "notices", "removalPreview"]);
  const api = authed.use(async ({ context, path, next }) => {
    const read = readMethods.has(path.at(-1) ?? "");
    if ((read ? reads : writes)(context.actor.userId) > (read ? 300 : 60))
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Too many changes. Try again in a minute.",
      });
    return next();
  }).koalaAccess;
  return {
    koalaAccess: {
      me: api.me.handler(({ context }) => service.me(context.actor)),
      company: api.company.handler(({ context }) => service.company(context.actor)),
      agent: api.agent.handler(({ context, input }) => service.agent(context.actor, input.botId)),
      team: api.team.handler(({ context, input }) => service.team(context.actor, input.teamId)),
      teamSave: api.teamSave.handler(({ context, input }) =>
        service.teamSave(context.actor, input),
      ),
      teamRemove: api.teamRemove.handler(({ context, input }) =>
        service.teamRemove(context.actor, input.teamId),
      ),
      teamLeader: api.teamLeader.handler(({ context, input }) =>
        service.teamLeader(context.actor, input),
      ),
      teamMember: api.teamMember.handler(({ context, input }) =>
        service.teamMember(context.actor, input),
      ),
      removalPreview: api.removalPreview.handler(({ context, input }) =>
        service.removalPreview(context.actor, input),
      ),
      personRole: api.personRole.handler(({ context, input }) =>
        service.personRole(context.actor, input),
      ),
      boundarySave: api.boundarySave.handler(({ context, input }) =>
        service.boundarySave(context.actor, input),
      ),
      boundaryRemove: api.boundaryRemove.handler(({ context, input }) =>
        service.boundaryRemove(context.actor, input.id),
      ),
      grantSet: api.grantSet.handler(({ context, input }) =>
        service.grantSet(context.actor, input),
      ),
      grantRemove: api.grantRemove.handler(({ context, input }) =>
        service.grantRemove(context.actor, input),
      ),
      privacySet: api.privacySet.handler(({ context, input }) =>
        service.privacySet(context.actor, input.policy),
      ),
      notices: api.notices.handler(({ context }) => service.notices(context.actor)),
      noticeRead: api.noticeRead.handler(({ context, input }) =>
        service.noticeRead(context.actor, input.noticeId),
      ),
    },
  };
}
