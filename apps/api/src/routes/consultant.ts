import { ORPCError } from "@orpc/server";
import {
  ConsultantError,
  claimKoalaPracticeInvites,
  createConsultantService,
  isConsultantAccount,
  SpaceOwnerRequiredError,
  securityRequestCaller,
} from "@rakazo/db";
import { throttleKey, windowCounter } from "../http/window-counter.js";
import type { RouterContext } from "./context.js";

export function consultantRoutes({ deps, os, authed }: RouterContext) {
  const service = createConsultantService(deps.prisma);
  const comments = windowCounter(60_000);
  const invites = windowCounter(60_000);
  const limited = (count: number, max: number) => {
    if (count > max)
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Troppi tentativi. Riprova fra un minuto.",
      });
  };
  const call = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof ConsultantError)
        throw new ORPCError(error.code, { message: error.message });
      if (error instanceof SpaceOwnerRequiredError)
        throw new ORPCError("FORBIDDEN", {
          message: "Solo il proprietario può gestire i consulenti",
        });
      throw error;
    }
  };
  return {
    consultant: {
      status: authed.consultant.status.handler(({ context }) =>
        call(async () => ({
          consultant: await isConsultantAccount(deps.prisma, context.actor.userId),
        })),
      ),
      profile: authed.consultant.profile.handler(({ context }) =>
        call(() => service.profile(context.actor.userId)),
      ),
      companies: authed.consultant.companies.handler(({ context }) =>
        call(() => service.companies(context.actor.userId)),
      ),
      documents: authed.consultant.documents.handler(({ context, input }) =>
        call(() => service.documents(context.actor.userId, input.spaceId)),
      ),
      document: authed.consultant.document.handler(({ context, input }) =>
        call(() => service.document(context.actor.userId, input.spaceId, input.pageId)),
      ),
      comments: authed.consultant.comments.handler(({ context, input }) =>
        call(() => service.comments(context.actor.userId, input.spaceId, input.pageId)),
      ),
      comment: authed.consultant.comment.handler(({ context, input }) => {
        limited(comments(context.actor.userId), 20);
        return call(() =>
          service.comment(context.actor.userId, input.spaceId, input.pageId, input.text),
        );
      }),
      removeComment: authed.consultant.removeComment.handler(({ context, input }) =>
        call(() =>
          service.removeComment(context.actor.userId, input.spaceId, input.pageId, input.commentId),
        ),
      ),
      markRead: authed.consultant.markRead.handler(({ context, input }) =>
        call(() => service.markRead(context.actor.userId, input)),
      ),
      previewInvite: os.consultant.previewInvite.handler(({ input }) => {
        limited(invites(throttleKey(securityRequestCaller()?.ip)), 30);
        return call(() => service.previewInvite(input.token));
      }),
      acceptInvite: authed.consultant.acceptInvite.handler(async ({ context, input }) => {
        limited(invites(context.actor.userId), 10);
        const accepted = await call(() => service.acceptInvite(context.actor.userId, input.token));
        // Koala fork, chat di pratica: the practice this invitation was for, if any.
        await claimKoalaPracticeInvites(deps.prisma);
        return accepted;
      }),
    },
    consultantAdmin: {
      list: authed.consultantAdmin.list.handler(({ context }) =>
        call(() => service.listConsultants(context.actor)),
      ),
      invite: authed.consultantAdmin.invite.handler(({ context, input }) =>
        call(() => service.invite(context.actor, deps.env.webOrigin, input.email)),
      ),
      cancelInvites: authed.consultantAdmin.cancelInvites.handler(({ context }) =>
        call(() => service.cancelInvites(context.actor)),
      ),
      remove: authed.consultantAdmin.remove.handler(({ context, input }) =>
        call(() => service.remove(context.actor, input.consultantId)),
      ),
    },
    consultantShares: {
      summary: authed.consultantShares.summary.handler(({ context }) =>
        call(() => service.summary(context.actor)),
      ),
      forPage: authed.consultantShares.forPage.handler(({ context, input }) =>
        call(() => service.forPage(context.actor, input.pageId)),
      ),
      set: authed.consultantShares.set.handler(({ context, input }) =>
        call(() => service.setShare(context.actor, input)),
      ),
      list: authed.consultantShares.list.handler(({ context }) =>
        call(() => service.ownDocuments(context.actor)),
      ),
      comments: authed.consultantShares.comments.handler(({ context, input }) =>
        call(() => service.ownerComments(context.actor, input)),
      ),
      comment: authed.consultantShares.comment.handler(({ context, input }) => {
        limited(comments(context.actor.userId), 20);
        return call(() => service.ownerComment(context.actor, input));
      }),
      removeComment: authed.consultantShares.removeComment.handler(({ context, input }) =>
        call(() => service.ownerRemoveComment(context.actor, input)),
      ),
      markRead: authed.consultantShares.markRead.handler(({ context, input }) =>
        call(() => service.ownerMarkRead(context.actor, input)),
      ),
    },
  };
}
