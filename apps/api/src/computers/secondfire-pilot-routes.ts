import {
  findPilotStop,
  leaveSite,
  readPilotChat,
  readPilotSetting,
  switchPilot,
} from "@secondfire/adapters";
import { createRepos, pilotHistory, pilotSignedInSites } from "@secondfire/db";
import type { RouterContext } from "../routes/context.js";
import { resolveThreadTarget } from "../threads/thread-target.js";
import { secondfireFreefallRuleRoutes } from "./secondfire-freefall-rules.js";

export function secondfireComputerRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const receiverDeps = () => ({
    prisma: deps.prisma,
    secretStore: deps.secrets,
    billingEnabled: deps.billing?.modelCreditsEnabled,
    deploymentModelConfigured: deps.env.deploymentModelConfigured,
    scripted: deps.env.agentRuntime === "scripted",
  });
  return {
    freefallRules: secondfireFreefallRuleRoutes(ctx),
    pilot: {
      get: authed.pilot.get.handler(({ context, input }) =>
        readPilotSetting(receiverDeps(), context.actor, input.botId),
      ),
      chat: authed.pilot.chat.handler(async ({ context, input }) => {
        const target = await resolveThreadTarget(deps.prisma, context.actor, input);
        return readPilotChat(receiverDeps(), context.actor, {
          threadId: target.threadId,
          botIds: target.kind === "bot" ? [target.botId] : target.memberBotIds,
        });
      }),
      stopped: authed.pilot.stopped.handler(async ({ context, input }) => {
        const { threadId } = await resolveThreadTarget(deps.prisma, context.actor, input);
        return findPilotStop(deps, context.actor, threadId, input.stopId);
      }),
      history: authed.pilot.history.handler(async ({ context, input }) => {
        const { threadId } = await resolveThreadTarget(deps.prisma, context.actor, input);
        const { spaceId } = context.actor;
        return pilotHistory(deps.prisma, { spaceId, threadId, runId: input.runId });
      }),
      signIns: authed.pilot.signIns.handler(async ({ context, input }) => {
        const { id: botId } = await createRepos(deps.prisma).getBot(context.actor, input.botId);
        return pilotSignedInSites(deps.prisma, { ...context.actor, botId });
      }),
      leave: authed.pilot.leave.handler(async ({ context, input }) => {
        const { id: botId } = await createRepos(deps.prisma).getBot(context.actor, input.botId);
        const { spaceId, userId } = context.actor;
        await leaveSite(deps, { spaceId, userId, botId }, input.site);
        return { ok: true as const };
      }),
      set: authed.pilot.set.handler(({ context, input }) =>
        switchPilot({ ...deps, ...receiverDeps() }, context.actor, input),
      ),
    },
  };
}
