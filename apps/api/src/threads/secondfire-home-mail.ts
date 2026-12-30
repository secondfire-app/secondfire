import { ORPCError } from "@orpc/server";
import { decideSend, readProposal, reviseMail } from "@secondfire/adapters";
import type { Actor, HomeMailRequest } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { pilotEnabled, pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import type { RouterContext } from "../routes/context.js";

export function homeMail({ deps, authed }: RouterContext) {
  return authed.dashboard.homeMail.handler(({ context, input }) => {
    if (!pilotWorkspaceAppEnabled("dashboard")) throw new ORPCError("NOT_FOUND");
    return readHomeMail(deps.prisma, context.actor, input, context.sessionId);
  });
}

export function readHomeMail(
  prisma: PrismaClient,
  actor: Actor,
  input: HomeMailRequest,
  sessionId?: string,
) {
  return readProposal(prisma, actor, input, sessionId && pilotEnabled() ? "offer" : "read");
}

export function homeSend({ deps, authed }: RouterContext) {
  return authed.dashboard.homeSend.handler(({ context, input }) => {
    if (
      !context.sessionId ||
      (input.action === "reserve" && (!pilotEnabled() || !pilotWorkspaceAppEnabled("dashboard")))
    )
      throw new ORPCError("NOT_FOUND");
    return decideSend(deps, context.actor, context.sessionId, input);
  });
}

export function reviseHomeMail({ deps, authed }: RouterContext) {
  return authed.dashboard.reviseHomeMail.handler(({ context, input }) => {
    if (!context.sessionId || !pilotEnabled() || !pilotWorkspaceAppEnabled("dashboard"))
      throw new ORPCError("NOT_FOUND");
    return reviseMail(deps, context.actor, context.sessionId, input);
  });
}
