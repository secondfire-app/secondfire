import { ORPCError } from "@orpc/server";
import {
  ChatModelUnavailableError,
  chatModelWhere,
  loadChatModelConnections,
  readChatModelPreference,
  resolveMemberMainModel,
  validateChatModelChoice,
} from "@rakazo/adapters";
import type {
  Actor,
  ChatModelOption,
  ChatModelTarget,
  ChatModelView,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { appliedModelRole, IsolationError } from "@rakazo/db";
import type { RouterContext } from "./context.js";

export function chatModelRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const requestModelDeps = () => ({ prisma: deps.prisma, secretStore: ctx.catalogSecretReader() });
  const menuFor = (actor: Actor, modelDeps: ReturnType<typeof requestModelDeps>) =>
    loadChatModelConnections(modelDeps, actor);
  async function targetFor(actor: Actor, target: ChatModelTarget, expectedUserId?: string) {
    if (expectedUserId && expectedUserId !== actor.userId) throw new ORPCError("FORBIDDEN");
    if ("botId" in target) {
      const bot = await deps.prisma.bot.findFirst({
        where: { id: target.botId, spaceId: actor.spaceId, archivedAt: null },
        select: { name: true, modelProvider: true, modelId: true, thinkingLevel: true },
      });
      if (!bot) throw new ORPCError("NOT_FOUND");
      return bot;
    }
    try {
      await ctx.groupRepos.getGroupTarget(actor, target.groupId);
    } catch (error) {
      if (error instanceof IsolationError) throw new ORPCError("NOT_FOUND");
      throw error;
    }
    return null;
  }
  return {
    chatModels: {
      get: authed.chatModels.get.handler(async ({ context, input }): Promise<ChatModelView> => {
        const actor = context.actor;
        const bot = await targetFor(actor, input.target, input.expectedUserId);
        const modelDeps = requestModelDeps();
        const [{ connections, states }, main] = await Promise.all([
          menuFor(actor, modelDeps),
          resolveMemberMainModel(modelDeps, actor),
        ]);
        const state = await readChatModelPreference(modelDeps, actor, input.target, states);
        const choices = connections.flatMap((connection) => connection.models);
        const defaultFromAgent = Boolean(bot?.modelProvider && bot.modelId);
        const matches = defaultFromAgent
          ? choices.filter(
              (item) =>
                item.provider === canonicalPiProviderId(bot!.modelProvider!) &&
                item.modelId === bot!.modelId,
            )
          : [];
        const selected = main?.organizationConnectionId
          ? choices.find(
              (item) =>
                item.credentialId === `organization:${main.organizationConnectionId}` &&
                item.provider === canonicalPiProviderId(main.provider) &&
                item.modelId === main.modelId,
            )
          : undefined;
        const candidate = defaultFromAgent
          ? (matches.find((item) => item.credentialId === selected?.credentialId) ??
            (matches.length === 1 ? matches[0]! : null))
          : (selected ?? null);
        const preference = candidate
          ? (await appliedModelRole(deps.prisma, actor, "main")).primary
          : null;
        const effort =
          (defaultFromAgent ? bot?.thinkingLevel : null) ??
          (preference?.credentialId === candidate?.credentialId &&
          preference?.provider === candidate?.provider &&
          preference?.modelId === candidate?.modelId
            ? preference?.thinkingLevel
            : null);
        const defaultModel =
          candidate && effort && candidate.thinkingLevels.includes(effort as ThinkingLevel)
            ? { ...candidate, thinkingLevel: effort as ThinkingLevel }
            : candidate;
        const defaultUnavailable = !defaultModel && Boolean(defaultFromAgent || main);
        const effective = state.available && state.choice ? state.choice : defaultModel;
        return {
          choice: state.choice,
          defaultUnavailable,
          unavailableModel: state.unavailableModel,
          noticeId: state.noticeId,
          unavailableChoice: state.choice && !state.available ? state.choice : null,
          effective,
          defaultModel,
          defaultFromAgent,
          connections,
        };
      }),
      set: authed.chatModels.set.handler(async ({ context, input }) => {
        const actor = context.actor;
        await targetFor(actor, input.target, input.expectedUserId);
        if (!input.choice) {
          await deps.prisma.chatModelPreference.deleteMany({
            where: chatModelWhere(actor, input.target),
          });
        } else {
          let choice: ChatModelOption;
          try {
            const modelDeps = requestModelDeps();
            const { states } = await menuFor(actor, modelDeps);
            choice = await validateChatModelChoice(modelDeps, actor, input.choice, states);
          } catch (error) {
            if (error instanceof ChatModelUnavailableError)
              throw new ORPCError("BAD_REQUEST", { message: error.message });
            throw error;
          }
          const data = {
            provider: choice.provider,
            modelId: choice.modelId,
            credentialId: choice.credentialId,
            thinkingLevel: choice.thinkingLevel ?? null,
            modelName: choice.name,
            unavailableModel: null,
            noticeId: null,
          };
          await deps.prisma.chatModelPreference.upsert({
            where:
              "botId" in input.target
                ? { userId_botId: { userId: actor.userId, botId: input.target.botId } }
                : { userId_groupId: { userId: actor.userId, groupId: input.target.groupId } },
            create: { ...chatModelWhere(actor, input.target), ...data },
            update: data,
          });
        }
        return { ok: true as const };
      }),
      acknowledge: authed.chatModels.acknowledge.handler(async ({ context, input }) => {
        await targetFor(context.actor, input.target, input.expectedUserId);
        await deps.prisma.chatModelPreference.updateMany({
          where: { ...chatModelWhere(context.actor, input.target), noticeId: input.noticeId },
          data: { noticeId: null },
        });
        return { ok: true as const };
      }),
    },
  };
}
