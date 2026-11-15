import { ORPCError } from "@orpc/server";
import {
  ChatModelUnavailableError,
  chatModelWhere,
  findConnectedModelCredential,
  loadChatModelConnections,
  readChatModelPreference,
  resolveMemberMainModel,
  selectConfiguredModel,
  validateChatModelChoice,
} from "@rakazo/adapters";
import type {
  Actor,
  ChatModelOption,
  ChatModelTarget,
  ChatModelView,
  ModelCatalogEntry,
  ModelRoleChoice,
  ThinkingLevel,
} from "@rakazo/contracts";
import { canonicalPiProviderId } from "@rakazo/contracts";
import { clampCatalogThinkingLevel } from "@rakazo/core";
import type { RouterContext } from "./context.js";

export function chatModelRoutes(ctx: RouterContext) {
  const { deps, authed, modelRoleCatalog } = ctx;
  const modelDeps = { prisma: deps.prisma, secretStore: deps.secrets };
  const menuFor = async (actor: Actor) => {
    const catalog = await modelRoleCatalog(actor, "main");
    return { catalog, ...(await loadChatModelConnections({ ...modelDeps, catalog }, actor)) };
  };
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
    const group = await deps.prisma.chatGroup.findFirst({
      where: { id: target.groupId, spaceId: actor.spaceId, archivedAt: null },
      select: { id: true },
    });
    if (!group) throw new ORPCError("NOT_FOUND");
    return null;
  }
  const option = (choice: ModelRoleChoice, entry?: ModelCatalogEntry): ChatModelOption => {
    const thinkingLevels = (entry?.thinkingLevels ?? []).filter((level) => level !== "off");
    return {
      ...choice,
      name: entry?.label ?? choice.modelId,
      thinkingLevels,
      thinkingLevel: clampCatalogThinkingLevel(
        choice.thinkingLevel ?? "medium",
        thinkingLevels,
      ) as ThinkingLevel | null,
    };
  };
  return {
    chatModels: {
      get: authed.chatModels.get.handler(async ({ context, input }): Promise<ChatModelView> => {
        const actor = context.actor;
        const bot = await targetFor(actor, input.target, input.expectedUserId);
        const [{ catalog, connections, states }, main, settings] = await Promise.all([
          menuFor(actor),
          resolveMemberMainModel(modelDeps, actor),
          deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
        ]);
        const state = await readChatModelPreference(modelDeps, actor, input.target, states);
        const find = (choice: { provider: string; modelId: string }) =>
          catalog.find(
            (entry) =>
              entry.provider === canonicalPiProviderId(choice.provider) &&
              entry.id === choice.modelId,
          );
        const overrideCredential =
          bot?.modelProvider && bot.modelId
            ? await findConnectedModelCredential(
                deps.prisma,
                modelDeps.secretStore,
                actor,
                bot.modelProvider,
                bot.modelId,
                { ignoreDisabled: true },
              )
            : null;
        const selected = selectConfiguredModel({
          override: bot,
          overrideCredential,
          main,
          hostedProvider: deps.billing?.modelCreditsEnabled ? deps.env.defaultProvider : undefined,
          defaults: {
            settings,
            deployment: deps.env.deploymentModelConfigured
              ? { provider: deps.env.defaultProvider, model: deps.env.defaultModel }
              : null,
          },
        });
        let defaultModel =
          selected.provider && selected.id
            ? option(
                {
                  provider: selected.provider,
                  modelId: selected.id,
                  credentialId: selected.credential?.id,
                  thinkingLevel: selected.thinkingLevel,
                },
                find({ provider: selected.provider, modelId: selected.id }),
              )
            : null;
        const pinned =
          bot?.modelProvider && bot.modelId
            ? {
                agentName: bot.name,
                modelName:
                  find({ provider: bot.modelProvider, modelId: bot.modelId })?.label ?? bot.modelId,
                effortFixed: bot.thinkingLevel !== null,
              }
            : null;
        // A fixed model stays named even when its connection is absent; it cannot be changed here.
        if (pinned && bot?.modelProvider && bot.modelId) {
          const entry = find({ provider: bot.modelProvider, modelId: bot.modelId });
          const ownModel = connections
            .flatMap((connection) => connection.models)
            .find(
              (model) =>
                model.provider === canonicalPiProviderId(bot.modelProvider!) &&
                model.modelId === bot.modelId &&
                (!overrideCredential || model.credentialId === overrideCredential.id),
            );
          defaultModel = option(
            {
              provider: bot.modelProvider,
              modelId: bot.modelId,
              credentialId: overrideCredential?.id,
              thinkingLevel: (bot.thinkingLevel ??
                (selected.provider === canonicalPiProviderId(bot.modelProvider) &&
                selected.id === bot.modelId
                  ? selected.thinkingLevel
                  : null)) as ThinkingLevel | null,
            },
            entry
              ? {
                  ...entry,
                  thinkingLevels: (ownModel?.thinkingLevels ?? []) as ThinkingLevel[],
                }
              : undefined,
          );
        }
        const canUseChoice =
          state.available &&
          state.choice &&
          (!pinned ||
            (!pinned.effortFixed &&
              state.choice.provider === canonicalPiProviderId(bot?.modelProvider ?? "") &&
              state.choice.modelId === bot?.modelId));
        const effective =
          canUseChoice && state.choice
            ? {
                ...state.choice,
                thinkingLevel:
                  (bot?.thinkingLevel as ThinkingLevel | null | undefined) ??
                  (clampCatalogThinkingLevel(
                    state.choice.thinkingLevel ?? "medium",
                    state.choice.thinkingLevels,
                  ) as ThinkingLevel | null),
              }
            : defaultModel;
        return {
          choice: state.choice,
          unavailableModel: state.unavailableModel,
          noticeId: state.noticeId,
          unavailableChoice: state.choice && !state.available ? state.choice : null,
          effective,
          defaultModel,
          pinned,
          connections,
          effortFixed: bot?.thinkingLevel != null,
        };
      }),
      set: authed.chatModels.set.handler(async ({ context, input }) => {
        const actor = context.actor;
        const bot = await targetFor(actor, input.target, input.expectedUserId);
        if (
          bot?.modelProvider &&
          bot.modelId &&
          input.choice &&
          (bot.thinkingLevel !== null ||
            canonicalPiProviderId(input.choice.provider) !==
              canonicalPiProviderId(bot.modelProvider) ||
            input.choice.modelId !== bot.modelId)
        )
          throw new ORPCError("BAD_REQUEST", { message: "Il modello è fissato dall’agente." });
        if (!input.choice) {
          await deps.prisma.chatModelPreference.deleteMany({
            where: chatModelWhere(actor, input.target),
          });
        } else {
          let choice: ChatModelOption;
          try {
            const { states } = await menuFor(actor);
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
          data: { unavailableModel: null, noticeId: null },
        });
        return { ok: true as const };
      }),
    },
  };
}
