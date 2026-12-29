import { ORPCError } from "@orpc/server";
import { firstJobSources } from "@secondfire/adapters";
import { isSecondfirePilot } from "@secondfire/core";
import { pilotWorkspaceAppEnabled } from "@secondfire/secondfire/runtime";
import type { RouterContext } from "../routes/context.js";

export function homeSources({ authed, deps, repos, mcpOAuth }: RouterContext) {
  return authed.dashboard.homeSources.handler(async ({ context: { actor }, input: { botId } }) => {
    if (!isSecondfirePilot() || !pilotWorkspaceAppEnabled("dashboard"))
      throw new ORPCError("NOT_FOUND");
    await repos.getBot(actor, botId);
    return firstJobSources(deps.prisma, actor, botId, deps.connectors, mcpOAuth);
  });
}
