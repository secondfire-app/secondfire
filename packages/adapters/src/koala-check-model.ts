import type { AgentRunModel, SecretStore } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { resolveChatModelPreference } from "./koala-chat-model.js";
import type { KoalaCheckModelResolver } from "./koala-checks-service.js";

export class KoalaCheckModelUnavailableError extends Error {}

type Scope = { userId: string; spaceId: string; botId: string };

/**
 * Koala fork: the model and effort a person's chat with this agent would use right now, on that
 * person's own connection. A saved chat choice wins, as in the run executor; otherwise the agent's
 * model or the person's main model. Throws when nothing usable is connected.
 */
export function koalaCheckModelResolver(deps: {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load">;
  resolveModel: (scope: Scope) => Promise<AgentRunModel>;
  resolveConnectedModel: (
    scope: { userId: string; spaceId: string },
    provider: string,
    modelId: string,
    registerSecrets?: (values: string[]) => void,
    requireStoredSecret?: boolean,
    thinkingLevel?: string | null,
    credentialId?: string,
  ) => Promise<AgentRunModel>;
}): KoalaCheckModelResolver {
  return async (scope) => {
    const bot = await deps.prisma.bot.findFirst({
      where: { id: scope.botId, spaceId: scope.spaceId },
      select: { modelProvider: true, modelId: true, thinkingLevel: true },
    });
    if (!bot) throw new KoalaCheckModelUnavailableError("Agent not found");
    const choice = await resolveChatModelPreference(deps, {
      run: {
        ...scope,
        trigger: "user",
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
      },
      bot,
      groupId: null,
      fromUser: true,
    });
    if (choice.unavailableReason)
      throw new KoalaCheckModelUnavailableError(choice.unavailableReason);
    // The same resolution a chat run makes, provider policy included.
    return choice.credentialId && choice.modelProvider && choice.modelId
      ? deps.resolveConnectedModel(
          scope,
          choice.modelProvider,
          choice.modelId,
          undefined,
          true,
          choice.thinkingLevel,
          choice.credentialId,
        )
      : deps.resolveModel(scope);
  };
}
