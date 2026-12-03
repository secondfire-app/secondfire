import { ORPCError } from "@orpc/server";
import { createAdapterContext } from "@rakazo/adapter-kit";
import { attachmentMaxBytes } from "@rakazo/contracts";
import {
  changeKoalaKnowledge,
  createKoalaAccessService,
  koalaDelegations,
  koalaKnowledgeAttachment,
  koalaResourcePermissions,
  koalaSharedKnowledge,
  shareKoalaKnowledge,
} from "@rakazo/db";
import { windowCounter } from "../http/window-counter.js";
import type { RouterContext } from "./context.js";

export function koalaAccessRoutes({ authed, deps }: RouterContext) {
  const service = createKoalaAccessService(deps.prisma);
  const resources = koalaResourcePermissions(deps.prisma);
  const delegations = koalaDelegations(deps.prisma);
  const reads = windowCounter(60_000),
    writes = windowCounter(60_000);
  const readMethods = new Set([
    "myPostizProfiles",
    "knowledge",
    "knowledgeAttachment",
    "resources",
    "delegations",
    "me",
    "company",
    "agent",
    "team",
    "notices",
    "guestAppointmentNotices",
    "removalPreview",
  ]);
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
      knowledge: api.knowledge.handler(({ context }) =>
        koalaSharedKnowledge(deps.prisma, context.actor),
      ),
      knowledgeShare: api.knowledgeShare.handler(({ context, input }) =>
        shareKoalaKnowledge(
          deps.prisma,
          context.actor,
          input,
          attachmentMaxBytes(deps.env),
          (key) =>
            deps.artifacts.get(
              key,
              createAdapterContext(context.actor, "knowledge", input.messageId),
            ),
        ),
      ),
      knowledgeChange: api.knowledgeChange.handler(({ context, input }) =>
        changeKoalaKnowledge(deps.prisma, context.actor, input),
      ),
      knowledgeAttachment: api.knowledgeAttachment.handler(({ context, input }) =>
        koalaKnowledgeAttachment(deps.prisma, context.actor, input.entryId, input.id),
      ),
      resources: api.resources.handler(({ context }) => resources.list(context.actor)),
      resourceChange: api.resourceChange.handler(({ context, input }) =>
        resources.change(context.actor, input),
      ),
      myPostizProfiles: api.myPostizProfiles.handler(({ context }) =>
        delegations.profiles(context.actor),
      ),
      delegations: api.delegations.handler(async ({ context }) =>
        (await delegations.list(context.actor)).map((row) => ({
          ...row,
          grantedAt: row.grantedAt.toISOString(),
          expiresAt: row.expiresAt?.toISOString() ?? null,
          revokedAt: row.revokedAt?.toISOString() ?? null,
        })),
      ),
      delegationGrant: api.delegationGrant.handler(({ context, input }) =>
        delegations.grant(context.actor, input),
      ),
      delegationRevoke: api.delegationRevoke.handler(({ context, input }) =>
        delegations.revoke(context.actor, input.id),
      ),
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
      guestAppointmentNotices: api.guestAppointmentNotices.handler(({ context }) =>
        service.guestAppointmentNotices(context.actor),
      ),
      guestAppointmentNoticeRead: api.guestAppointmentNoticeRead.handler(({ context, input }) =>
        service.guestAppointmentNoticeRead(context.actor, input.noticeId),
      ),
      noticeRead: api.noticeRead.handler(({ context, input }) =>
        service.noticeRead(context.actor, input.noticeId),
      ),
    },
  };
}
