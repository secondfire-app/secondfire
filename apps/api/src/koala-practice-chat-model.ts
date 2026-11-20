import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import type { KoalaPracticeModel } from "@rakazo/adapters";
import {
  koalaAllowedModels,
  koalaRuntimePracticeModel,
  koalaTargetDenial,
  SUBSCRIPTION_SIGN_IN_PROVIDERS,
} from "@rakazo/adapters";
import { canonicalPiProviderId, creditOfferingFromConnectionId } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { appliedModelRole, runAsTenant } from "@rakazo/db";

/**
 * Koala fork, chat di pratica: who writes in the chat of a practice, for the model that answers
 * them. `spaceId` is the company's space; `consultant` says the writer is the invited consultant.
 */
export type KoalaPracticeChatWriter = {
  userId: string;
  spaceId: string;
  consultant: boolean;
  /** The practice's agent the answer speaks for. */
  botId: string;
};

/** The writer's model from their own connections, or null when they have none to use. */
export type KoalaPracticeChatModelResolver = (
  writer: KoalaPracticeChatWriter,
) => Promise<KoalaPracticeModel | null>;

/**
 * Blocco C. A consultant's model settings live in their own account, outside any company: the
 * same place their session reads them (consultant-http.ts gives it this space name).
 */
export const KOALA_CONSULTANT_MODEL_SPACE = "consultant";
/** Never a consultant's: the installation's own local models are the company's. */
const COMPANY_ONLY_PROVIDERS = new Set(["local", "scripted"]);

type ResolveConnected = (
  scope: { userId: string; spaceId: string },
  provider: string,
  modelId: string,
  registerSecrets?: (values: string[]) => void,
  requireStoredSecret?: boolean,
  thinkingLevel?: string | null,
  credentialId?: string,
) => Promise<AgentRunRequest["model"]>;

export type KoalaConsultantModel = {
  provider: string;
  modelId: string;
  credentialId: string;
  label: string;
};

/**
 * The consultant's main model and the connection of their own account that serves it, or null.
 * Read in the consultant's own context, where no row of any company is visible. A main model
 * without a connection of theirs (a credit offering, the deployment's model) is no model.
 */
export function koalaConsultantModel(
  prisma: PrismaClient,
  userId: string,
): Promise<KoalaConsultantModel | null> {
  const own = { userId, spaceId: KOALA_CONSULTANT_MODEL_SPACE };
  return runAsTenant(own, async () => {
    const { primary } = await appliedModelRole(prisma, own, "main");
    if (!primary?.credentialId || creditOfferingFromConnectionId(primary.credentialId)) return null;
    if (COMPANY_ONLY_PROVIDERS.has(canonicalPiProviderId(primary.provider))) return null;
    const credential = await prisma.userModelCredential.findFirst({
      where: { id: primary.credentialId, userId },
      select: { id: true, provider: true, label: true },
    });
    if (
      !credential ||
      canonicalPiProviderId(credential.provider) !== canonicalPiProviderId(primary.provider)
    )
      return null;
    return {
      provider: primary.provider,
      modelId: primary.modelId,
      credentialId: credential.id,
      label: credential.label,
    };
  });
}

/** Models a consultant may connect with a key of their own: those Koala Gateway admits. */
export function koalaConsultantModelChoices(): Array<{ provider: string; models: string[] }> {
  const byProvider = new Map<string, string[]>();
  for (const entry of koalaAllowedModels()) {
    if (COMPANY_ONLY_PROVIDERS.has(entry.provider)) continue;
    if (koalaTargetDenial(entry.provider, entry.id, "api-key")) continue;
    byProvider.set(entry.provider, [...(byProvider.get(entry.provider) ?? []), entry.id]);
  }
  return [...byProvider]
    .map(([provider, models]) => ({ provider, models: [...new Set(models)].sort() }))
    .sort((a, b) => a.provider.localeCompare(b.provider));
}

/** The name a subscription is known by, for «Accedi con …». */
const SUBSCRIPTION_NAMES: Record<string, string> = {
  "openai-codex": "ChatGPT",
  anthropic: "Claude",
  xai: "Grok",
  "github-copilot": "GitHub Copilot",
};

/**
 * Subscriptions a consultant may sign in to (OAuth), owner's decision of 20/11: those company
 * people may sign in to, with the models Koala Gateway admits by sign-in. The connection is saved
 * in the consultant's own account, like a key.
 */
export function koalaConsultantSubscriptions(): Array<{
  provider: string;
  label: string;
  models: string[];
}> {
  return Object.keys(SUBSCRIPTION_SIGN_IN_PROVIDERS)
    .map((provider) => ({
      provider,
      label: SUBSCRIPTION_NAMES[provider] ?? provider,
      models: [
        ...new Set(
          koalaAllowedModels()
            .filter(
              (entry) =>
                entry.provider === provider && !koalaTargetDenial(provider, entry.id, "oauth"),
            )
            .map((entry) => entry.id),
        ),
      ].sort(),
    }))
    .filter((subscription) => subscription.models.length > 0);
}

/**
 * Blocco C, who pays for the tokens.
 * - The consultant: only their own account's connection, with its stored key, required. Never
 *   the company's credentials, credits or connections: their settings are read outside the
 *   company, the resolution takes no company space, and no fallback exists (requireStoredSecret).
 * - A company person: their own connections and the agent's model, exactly as a chat today.
 * The model then runs with no tools, through Koala Gateway, under «chat di pratica».
 */
export function koalaPracticeChatModelResolver(deps: {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  resolveModel: (scope: {
    userId: string;
    spaceId: string;
    botId?: string;
  }) => Promise<AgentRunRequest["model"]>;
  resolveConnectedModel: ResolveConnected;
}): KoalaPracticeChatModelResolver {
  return async (writer) => {
    let model: AgentRunRequest["model"];
    if (writer.consultant) {
      const own = await koalaConsultantModel(deps.prisma, writer.userId);
      if (!own) return null;
      model = await runAsTenant(
        { userId: writer.userId, spaceId: KOALA_CONSULTANT_MODEL_SPACE },
        () =>
          deps.resolveConnectedModel(
            { userId: writer.userId, spaceId: KOALA_CONSULTANT_MODEL_SPACE },
            own.provider,
            own.modelId,
            undefined,
            true,
            "off",
            own.credentialId,
          ),
      );
      if (COMPANY_ONLY_PROVIDERS.has(canonicalPiProviderId(model.provider))) return null;
    } else {
      model = await deps.resolveModel({
        userId: writer.userId,
        spaceId: writer.spaceId,
        botId: writer.botId,
      });
    }
    return koalaRuntimePracticeModel(deps.runtime, model, writer);
  };
}
