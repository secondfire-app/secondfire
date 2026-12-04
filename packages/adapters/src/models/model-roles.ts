import { holdsUnspentCreditGrant, organizationForMember } from "@rakazo/db";
import { cheapestModelCreditOffering } from "../model-credits/offerings.js";
import type { AgentRunRequest, SecretStore } from "@rakazo/adapter-kit";
import type {
  ModelRole,
  ModelRoleChoice,
  ModelRoleSettings,
  SettingsScope,
} from "@rakazo/contracts";
import {
  backupChoiceKey,
  modelRoleConnectionId,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  usableModelId,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  appliedModelRole,
  organizationModelConnectionIn,
  readKoalaCompanyModels,
} from "@rakazo/db";
import { resolveAutoReviewChecker } from "../approvals/auto-review.js";
import { modelCreditOfferings } from "../model-credits/offerings.js";
import { koalaPickerAdmits, ModelProviderNotAllowedError } from "../model-provider-policy.js";
import type { SavedDeploymentModel } from "./deployment-model.js";
import { adminDeploymentModel } from "./deployment-model.js";
import type { ModelChoice, ModelCredential } from "./model-selection.js";

export { ORGANIZATION_MODEL_CONNECTION_PREFIX } from "@rakazo/contracts";

/** The deployment's configuration that stands in for a member who chose nothing. */
export type DeploymentModelDefaults = {
  /** The default saved for everyone, ahead of the environment's while it applies. */
  settings?: SavedDeploymentModel | null;
  /** The environment's model, when the deployment can run it. */
  deployment?: { provider: string; model: string } | null;
  env?: NodeJS.ProcessEnv;
  includedApproval?: boolean;
  /** The member's own-key organization still has its one-time credit grant to spend. */
  unspentCreditGrant?: boolean;
};

/** What runs for a purpose without a member's choice, in the same shape as one. */
export function deploymentModelRole(
  role: ModelRole,
  defaults: DeploymentModelDefaults,
): ModelRoleSettings {
  if (role === "approval") {
    const checker = resolveAutoReviewChecker(defaults.env, defaults.includedApproval);
    return {
      primary: checker ? { provider: checker.provider, modelId: checker.model } : null,
      backups: [],
    };
  }
  // No computer model means the main model works the screen itself.
  if (role === "computer") return { primary: null, backups: [] };
  // So the grant pays for many replies rather than a few expensive ones. Without offerings the
  // deployment's one model is the only one there is.
  const cheapest = defaults.unspentCreditGrant
    ? cheapestModelCreditOffering(defaults.env)
    : undefined;
  if (cheapest)
    return { primary: { provider: cheapest.provider, modelId: cheapest.modelId }, backups: [] };
  const admin = adminDeploymentModel(defaults.settings, defaults.env);
  if (admin) return { primary: { provider: admin.provider, modelId: admin.modelId }, backups: [] };
  const saved = defaults.settings;
  // Koala: a saved deployment connection that is no longer admitted must not choose another key.
  if (
    saved?.deploymentModelCredentialCipher &&
    !saved.modelCreditsEnabled &&
    !modelCreditOfferings(defaults.env)
  )
    throw new ModelProviderNotAllowedError();
  if (saved?.defaultModelProvider && usableModelId(saved.defaultModelId))
    return {
      primary: { provider: saved.defaultModelProvider, modelId: saved.defaultModelId! },
      backups: [],
    };
  if (defaults.deployment?.provider && usableModelId(defaults.deployment.model))
    return {
      primary: { provider: defaults.deployment.provider, modelId: defaults.deployment.model },
      backups: [],
    };
  const offerings = modelCreditOfferings(defaults.env);
  const first = offerings?.offerings.find((entry) => entry.id === offerings.defaultOfferingId);
  return {
    primary: first ? { provider: first.provider, modelId: first.modelId } : null,
    backups: [],
  };
}

export type EffectiveModelRole = ModelRoleSettings & {
  /** Whose model leads: the member's own, the deployment's, or nobody's. */
  primarySource: "member" | "deployment" | null;
};

/** The member's ordered models for a purpose, with the deployment's filling what they left empty. */
export async function effectiveModelRole(
  prisma: Pick<
    PrismaClient,
    "spaceModelRoleChoice" | "userModelRoleChoice" | "spaceSettingOverride"
  >,
  scope: { userId: string; spaceId: string },
  role: ModelRole,
  defaults: DeploymentModelDefaults,
  requested?: SettingsScope,
): Promise<EffectiveModelRole> {
  const own = await appliedModelRole(prisma, scope, role, requested);
  if (own.primary) return { ...own, primarySource: "member" };
  const deployment = deploymentModelRole(role, defaults);
  return {
    primary: deployment.primary,
    backups: own.backups.length ? own.backups : deployment.backups,
    primarySource: deployment.primary ? "deployment" : null,
  };
}

/** Whether the member's own-key organization still has some of its one-time credit grant. */
export async function memberHoldsUnspentCreditGrant(
  prisma: PrismaClient,
  scope: { userId: string; spaceId: string },
): Promise<boolean> {
  // Only a choice among offerings depends on the grant, so without them nothing is read.
  if (!modelCreditOfferings()) return false;
  const membership = await organizationForMember(prisma, scope);
  if (!membership) return false;
  return holdsUnspentCreditGrant(prisma, membership.organizationId);
}

export type MemberMainModel = ModelRoleChoice & {
  /** The connection that serves it; null when only the deployment can. */
  credential: ModelCredential;
  organizationConnectionId?: string;
};

function organizationModelMatches(modelId: string) {
  return { grantedModels: { some: { modelId } } };
}

export async function selectedOrganizationModelConnection(
  prisma: PrismaClient,
  scope: { userId: string; spaceId: string },
  connectionId: string,
  provider: string,
  modelId: string,
) {
  if (
    !connectionId.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX) ||
    !koalaPickerAdmits(provider, modelId)
  )
    return null;
  const id = connectionId.slice(ORGANIZATION_MODEL_CONNECTION_PREFIX.length);
  return readKoalaCompanyModels(scope, "authorize the selected organization model", () =>
    prisma.organizationModelConnection.findFirst({
      where: {
        id,
        provider,
        ...organizationModelMatches(modelId),
        ...organizationModelConnectionIn(scope),
      },
      select: { ciphertext: true, secretId: true, modelId: true, supportsImages: true },
    }),
  );
}

/** Resolve an unpinned bot or routine only to a company connection, without choosing between two payers. */
export async function companyModelForChoice(
  prisma: PrismaClient,
  scope: { userId: string; spaceId: string },
  provider: string,
  modelId: string,
  requestedId?: string | null,
) {
  if (!koalaPickerAdmits(provider, modelId)) return null;
  if (requestedId)
    return (await selectedOrganizationModelConnection(
      prisma,
      scope,
      requestedId,
      provider,
      modelId,
    ))
      ? requestedId
      : null;
  const preferred = await resolveMemberMainModel({ prisma }, scope);
  if (
    preferred?.provider === provider &&
    preferred.modelId === modelId &&
    (await selectedOrganizationModelConnection(
      prisma,
      scope,
      ORGANIZATION_MODEL_CONNECTION_PREFIX + preferred.organizationConnectionId,
      provider,
      modelId,
    ))
  )
    return ORGANIZATION_MODEL_CONNECTION_PREFIX + preferred.organizationConnectionId;
  const rows = await readKoalaCompanyModels(
    scope,
    "match the company connection serving this exact model",
    () =>
      prisma.organizationModelConnection.findMany({
        where: {
          provider,
          ...organizationModelMatches(modelId),
          ...organizationModelConnectionIn(scope),
        },
        select: { id: true },
        take: 2,
      }),
  );
  return rows.length === 1 ? ORGANIZATION_MODEL_CONNECTION_PREFIX + rows[0]!.id : null;
}

/** The member's explicit organization selection, before checking connection access. */
export async function memberOrganizationMainModel(
  prisma: PrismaClient,
  scope: { userId: string; spaceId: string },
): Promise<MemberMainModel | null> {
  const organization = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: scope.spaceId, userId: scope.userId } },
    select: {
      organizationModelConnectionId: true,
      organizationModelProvider: true,
      organizationModelId: true,
    },
  });
  if (
    organization?.organizationModelConnectionId &&
    organization.organizationModelProvider &&
    organization.organizationModelId
  ) {
    return {
      provider: organization.organizationModelProvider,
      modelId: organization.organizationModelId,
      credential: null,
      organizationConnectionId: organization.organizationModelConnectionId,
    };
  }
  return null;
}

/** The member's main model and the connection that serves it, resolved as validation does. */
export async function resolveMemberMainModel(
  deps: { prisma: PrismaClient; secretStore?: Pick<SecretStore, "load"> },
  scope: { userId: string; spaceId: string },
  forRun = false,
): Promise<MemberMainModel | null> {
  const { primary } = await appliedModelRole(deps.prisma, scope, "main");
  if (!primary?.credentialId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX))
    return memberOrganizationMainModel(deps.prisma, scope);
  const id = primary.credentialId.slice(ORGANIZATION_MODEL_CONNECTION_PREFIX.length);
  const authorized = await readKoalaCompanyModels(
    scope,
    "validate the account choice in the current company",
    () =>
      deps.prisma.organizationModelConnection.findFirst({
        where: {
          id,
          provider: primary.provider,
          ...organizationModelMatches(primary.modelId),
          ...organizationModelConnectionIn(scope),
        },
        select: { id: true },
      }),
  );
  // A turn with a revoked main choice may try its configured company backups.
  // Suppress its old label, which may belong to a different office or chat audience.
  if (!authorized) return forRun ? null : memberOrganizationMainModel(deps.prisma, scope);
  return { ...primary, organizationConnectionId: id, credential: null };
}

/** Select configuration without loading secrets or applying a runtime-specific fallback. */
export function selectConfiguredModel(input: {
  /** The bot's or the run's own model; null follows the main model. */
  override: ModelChoice | null;
  hostedProvider?: string;
  overrideCredential: ModelCredential;
  main: MemberMainModel | null;
  defaults: DeploymentModelDefaults;
}) {
  const { override: bot, overrideCredential, main } = input;
  const hasOverride = Boolean(bot?.modelProvider && usableModelId(bot.modelId));
  // Resolve the choice first. Losing its credential must not select another model.
  const fallback =
    !hasOverride && !main ? deploymentModelRole("main", input.defaults).primary : null;
  const selected = hasOverride
    ? {
        provider: bot!.modelProvider!,
        id: usableModelId(bot!.modelId),
        credential: overrideCredential,
      }
    : main
      ? {
          provider: main.provider,
          id: main.modelId,
          credential: main.credential,
          connectionId: main.organizationConnectionId
            ? `${ORGANIZATION_MODEL_CONNECTION_PREFIX}${main.organizationConnectionId}`
            : modelRoleConnectionId(main),
        }
      : { provider: fallback?.provider, id: fallback?.modelId ?? null, credential: null };
  // The main model's effort belongs to that model, so an override of the same model keeps it.
  const mainThinking =
    main &&
    selected.id &&
    backupChoiceKey(main) ===
      backupChoiceKey({ provider: selected.provider ?? "", modelId: selected.id })
      ? (main.thinkingLevel ?? null)
      : null;
  return {
    ...selected,
    thinkingLevel:
      ((bot?.thinkingLevel ?? mainThinking) as AgentRunRequest["model"]["thinkingLevel"]) ?? null,
  };
}
