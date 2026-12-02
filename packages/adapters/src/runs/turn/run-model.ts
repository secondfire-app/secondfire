import type {
  AgentModelOAuthCredential,
  AgentRunRequest,
  AgentRuntime,
  ModelBilling,
  ModelCredentialFailedState,
  ModelCredentialRetireReason,
} from "@rakazo/adapter-kit";
import {
  canonicalPiProviderId,
  creditOfferingFromConnectionId,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "@rakazo/contracts";
import { MISSING_MODEL_RUN_ERROR, savedThinkingLevel } from "@rakazo/core";
import { readKoalaCompanyModels, runAsSystem } from "@rakazo/db";
import {
  approvedModelCreditOffering,
  modelCreditOfferings,
} from "../../model-credits/offerings.js";
import {
  approvedModelCreditMaterial,
  ModelCreditConnectionUnavailableError,
} from "../../model-credits/routing.js";
import { koalaPickerAdmits, ModelProviderNotAllowedError } from "../../model-provider-policy.js";
import {
  HostedModelCreditsRequiredError,
  hostedModelCreditObserver,
} from "../../models/credits/model-credit-observer.js";
import type { SavedDeploymentModel } from "../../models/deployment-model.js";
import {
  loadAdminDeploymentModelKey,
  matchingAdminDeploymentModel,
  resolveDeploymentModel,
} from "../../models/deployment-model.js";
import {
  CLOUDFLARE_AI_GATEWAY_CONFIG_MESSAGE,
  CLOUDFLARE_WORKERS_AI_PROVIDER_ID,
  cloudflareModelConfigMessage,
  cloudflareProviderEnv,
} from "../../models/endpoints/cloudflare-ai-gateway.js";
import { assertAllowedOpenAiCompatibleUrl } from "../../models/endpoints/openai-compatible-url.js";
import {
  kickModelCredentialRefresh,
  persistRefreshedModelCredential,
  refreshStoredModelCredential,
  resolveStoredModelAuth,
  retireToReconnectMarker,
  withModelCredentialLock,
} from "../../models/model-credential-refresh.js";
import {
  MODEL_PROVIDER_NOT_ALLOWED_ERROR,
  modelProviderAllowed,
  modelProviderAllowlist,
} from "../../models/model-provider-allowlist.js";
import {
  companyModelForChoice,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  resolveMemberMainModel,
  selectConfiguredModel,
  selectedOrganizationModelConnection,
} from "../../models/model-roles.js";
import type { StoredModelSecret } from "../../models/model-secret.js";
import {
  modelBilling,
  parseModelSecret,
  secretValuesToRedact,
  serializeModelSecret,
} from "../../models/model-secret.js";
import type { findConnectedModelCredential } from "../../models/model-selection.js";
import {
  enabledOpenAiCompatibleModelIds,
  hasHostedModelCredits,
  ModelConnectionGoneError,
  UNKNOWN_PROVIDER_MODEL,
  UnavailableModelForAuthError,
  validateModelAuthAvailability,
} from "../../models/model-selection.js";
import { connectionModelSettings } from "../../models/model-settings.js";
import { UNAVAILABLE_MODEL_FOR_AUTH_MESSAGE } from "../../runtime/pi/models/pi-catalog-availability.js";
import { codexLiveModel } from "../../runtime/pi/models/pi-codex-catalog.js";
import { LOCAL_PROVIDER_ID } from "../../runtime/pi/models/pi-local-provider.js";
import {
  CHATGPT_OAUTH_PROVIDER,
  isRetiredModelCredentialError,
} from "../../runtime/pi/models/pi-oauth.js";
import type { FleetPrepareDeps } from "../../tools/fleet-tools.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";

export function runtimeFallbackModel(runtime: AgentRuntime) {
  return runtime.describe().capabilities.scripted ? { provider: "scripted", id: "scripted" } : null;
}

export function isTerminalModelSetupError(error: unknown): boolean {
  return (
    error instanceof ModelProviderNotAllowedError ||
    error instanceof UnavailableModelForAuthError ||
    error instanceof ModelCreditConnectionUnavailableError ||
    error instanceof HostedModelCreditsRequiredError ||
    isRetiredModelCredentialError(error) ||
    (error instanceof Error &&
      (error.message === CLOUDFLARE_AI_GATEWAY_CONFIG_MESSAGE ||
        error.message === cloudflareModelConfigMessage(CLOUDFLARE_WORKERS_AI_PROVIDER_ID)))
  );
}

export async function fleetPrepareDeps(
  deps: ExecutorDeps,
  scope: { userId: string; spaceId: string },
): Promise<FleetPrepareDeps> {
  const hostedProvider = (await modelCreditBillingEnabled(deps))
    ? resolveDeploymentModel().provider
    : undefined;
  return {
    prisma: deps.prisma,
    ...(deps.inboundEmailDomain ? { inboundEmailDomain: deps.inboundEmailDomain } : {}),
    modelChange: {
      hostedProvider,
      secretStore: deps.secretStore,
      codexCatalog: deps.codexCatalog,
      allowPrivateEndpoint: deps.mcpAllowPrivateEndpoint === true,
      refreshExpiredCredential: (credentialScope, secretId, provider) =>
        kickModelCredentialRefresh(
          deps.prisma,
          deps.secretStore,
          credentialScope,
          secretId,
          provider,
        ),
      defaultModel: async () => {
        const [main, settings] = await Promise.all([
          resolveMemberMainModel(deps, scope),
          deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
        ]);
        const selected = selectConfiguredModel({
          override: null,
          overrideCredential: null,
          main,
          hostedProvider,
          defaults: {
            settings,
            deployment: deps.deploymentModelConfigured ? resolveDeploymentModel() : null,
          },
        });
        return { provider: selected.provider ?? null, model: selected.id ?? null };
      },
    },
  };
}

function operatorModelKey(deps: ExecutorDeps, provider: string) {
  return provider === resolveDeploymentModel().provider ? deps.deploymentModelKey : undefined;
}

/**
 * A run can afford a longer catalog wait than the models.list read bound — the
 * account answer decides whether a statically excluded model is allowed at all.
 * Still bounded well under the fetch's own abort timeout.
 */
const CODEX_LIVE_RUN_WAIT_MS = 8_000;

// Listed connections serve enabled ids and their space default; legacy connections serve any id.
function assertCompatibleModelEnabled(
  credential: { provider: string; defaultModel?: string | null },
  secret: StoredModelSecret,
  modelId: string,
) {
  if (credential.provider !== OPENAI_COMPATIBLE_PROVIDER_ID) return;
  if (secret.kind !== "openai_compatible") return;
  if (secret.enabledModelIds !== undefined) {
    if (!enabledOpenAiCompatibleModelIds(secret, credential.defaultModel).includes(modelId)) {
      throw new UnavailableModelForAuthError(UNKNOWN_PROVIDER_MODEL);
    }
    return;
  }
}

export async function modelCreditBillingEnabled(
  deps: Pick<ExecutorDeps, "prisma" | "billingEnabled">,
): Promise<boolean> {
  if (deps.billingEnabled !== undefined) return deps.billingEnabled;
  return (
    (
      await deps.prisma.deploymentSettings.findUnique({
        where: { id: "default" },
        select: { modelCreditsEnabled: true },
      })
    )?.modelCreditsEnabled === true
  );
}

export async function resolveModelKey(...args: Parameters<typeof resolveModelKeyMaterial>) {
  const [deps, userId, spaceId, , provider] = args;
  const selectedConnection = args[7]?.connectionId;
  if (selectedConnection?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)) {
    if (args[3] || args[7]?.creditOfferingId || args[7]?.operatorFunded)
      throw new UnavailableModelForAuthError("Conflicting model funding sources");
    return resolveOrganizationModelKey(
      deps,
      { userId, spaceId },
      selectedConnection,
      provider,
      args[5],
      args[6],
    );
  }
  // Legacy personal and hosted-credit selections never acquire company funding implicitly.
  if (
    !args[7]?.operatorFunded &&
    !(provider === "scripted" && deps.runtime?.describe().capabilities.scripted)
  ) {
    if (args[3] || selectedConnection || args[7]?.creditOfferingId || args[7]?.requireStoredSecret)
      throw new ModelConnectionGoneError("Seleziona un modello collegato dall’azienda.");
    const scope = { userId, spaceId };
    const id = await companyModelForChoice(deps.prisma, scope, provider, args[5]);
    if (!id)
      throw new ModelConnectionGoneError("Manca un collegamento aziendale per questo modello.");
    return resolveOrganizationModelKey(deps, scope, id, provider, args[5], args[6]);
  }
  const operatorFunded = args[7]?.operatorFunded === true;
  if (operatorFunded && (args[3] || args[7]?.creditOfferingId || args[7]?.requireStoredSecret))
    throw new UnavailableModelForAuthError("Conflicting model funding sources");
  const billingEnabled = !operatorFunded && (await modelCreditBillingEnabled(deps));
  const scope = { userId, spaceId };
  if (
    modelCreditOfferings() &&
    !args[3] &&
    args[7]?.requireStoredSecret &&
    !args[7]?.creditOfferingId
  )
    throw new UnavailableModelForAuthError("Selected personal connection is unavailable");
  if (!args[3] && billingEnabled && (await hasHostedModelCredits(deps.prisma, scope, provider))) {
    args[3] = null;
    // Funded managed backups use deployment credentials just like the primary.
    args[7] = { ...args[7], requireStoredSecret: false };
  }
  const creditOfferingId = args[7]?.creditOfferingId;
  if (creditOfferingId) {
    if (
      args[3] ||
      !billingEnabled ||
      approvedModelCreditOffering(provider, args[5])?.id !== creditOfferingId ||
      !(await hasHostedModelCredits(deps.prisma, scope, provider, true))
    )
      throw new UnavailableModelForAuthError("Selected credit offering is unavailable");
    args[7] = { ...args[7], requireStoredSecret: false };
  }
  const credential = args[3];
  const material = await resolveModelKeyMaterial(...args);
  const deployment = resolveDeploymentModel();
  // Local and compatible endpoints can intentionally be keyless. Host auth is
  // allowed only for the deployment provider that explicitly opted into it.
  const keyless =
    provider === LOCAL_PROVIDER_ID ||
    (provider === OPENAI_COMPATIBLE_PROVIDER_ID && Boolean(material.baseUrl)) ||
    (provider === "scripted" && deps.runtime?.describe().capabilities.scripted) ||
    (!credential && deployment.provider === provider && deployment.hostCredentials);
  // Match Pi's OpenRouter fallback only when no explicit key overrides it.
  const runtimeKey =
    material.apiKey === undefined && provider === "openrouter"
      ? process.env.OPENROUTER_API_KEY
      : undefined;
  if (!material.apiKey?.trim() && !runtimeKey?.trim() && !keyless) {
    throw new UnavailableModelForAuthError(MISSING_MODEL_RUN_ERROR);
  }
  const apiKey = material.apiKey ?? runtimeKey;
  if (apiKey) args[6]?.([apiKey]);
  const callObserver =
    !credential && billingEnabled ? await hostedModelCreditObserver(deps.prisma, scope) : undefined;
  const fundingOfferingId =
    creditOfferingId ??
    (!operatorFunded && !credential
      ? approvedModelCreditOffering(provider, args[5])?.id
      : undefined);
  if (callObserver || fundingOfferingId) material.billing = modelBilling({ credits: true });
  material.billing ??= modelBilling({});
  return {
    ...material,
    apiKey,
    redact: [...new Set([...material.redact, ...(apiKey ? [apiKey] : [])])],
    callObserver,
    connectionId: fundingOfferingId ? `credits:${fundingOfferingId}` : credential?.id,
  };
}

export async function resolveOrganizationModelKey(
  deps: CompanyModelDeps,
  scope: { userId: string; spaceId: string },
  connectionId: string,
  provider: string,
  modelId: string,
  registerSecrets?: (values: string[]) => void,
): Promise<
  Awaited<ReturnType<typeof resolveModelKeyMaterial>> & {
    connectionId: string;
    callObserver?: undefined;
  }
> {
  if (!modelProviderAllowed(modelProviderAllowlist(), provider))
    throw new UnavailableModelForAuthError(MODEL_PROVIDER_NOT_ALLOWED_ERROR);
  const row = await selectedOrganizationModelConnection(
    deps.prisma,
    scope,
    connectionId,
    provider,
    modelId,
  );
  if (!row)
    throw new ModelConnectionGoneError(
      "Il collegamento aziendale non è disponibile. Chiedi al titolare o a un amministratore.",
    );
  return organizationModelMaterial(
    deps,
    scope,
    connectionId,
    provider,
    modelId,
    row,
    async (expected) => {
      const current = await selectedOrganizationModelConnection(
        deps.prisma,
        scope,
        connectionId,
        provider,
        modelId,
      );
      return Boolean(
        current &&
          (!expected ||
            (current.secretId === expected.secretId && current.ciphertext === expected.ciphertext)),
      );
    },
    registerSecrets,
  );
}

type CompanyConnection = {
  id: string;
  provider: string;
  modelId: string;
  secretId: string;
  ciphertext: string;
  supportsImages: boolean;
};
type CompanyModelDeps = Pick<
  ExecutorDeps,
  "prisma" | "secretStore" | "mcpAllowPrivateEndpoint" | "codexCatalog"
>;
type CompanyScope = { userId: string; spaceId: string };

export async function resolvePracticeCompanyModel(
  deps: CompanyModelDeps,
  scope: CompanyScope & { practiceId: string },
  row: CompanyConnection,
  stillAuthorized: (
    expected?: Pick<CompanyConnection, "secretId" | "ciphertext">,
  ) => Promise<boolean>,
): Promise<AgentRunRequest["model"]> {
  const resolved = await organizationModelMaterial(
    deps,
    scope,
    ORGANIZATION_MODEL_CONNECTION_PREFIX + row.id,
    row.provider,
    row.modelId,
    row,
    stillAuthorized,
    undefined,
    scope.practiceId,
  );
  return { provider: row.provider, id: row.modelId, ...resolvedModelRunFields(resolved, "off") };
}

async function organizationModelMaterial(
  deps: CompanyModelDeps,
  scope: CompanyScope,
  connectionId: string,
  provider: string,
  modelId: string,
  row: Pick<CompanyConnection, "ciphertext" | "secretId" | "modelId" | "supportsImages">,
  stillAuthorized: (
    expected?: Pick<CompanyConnection, "secretId" | "ciphertext">,
  ) => Promise<boolean>,
  registerSecrets?: (values: string[]) => void,
  practiceId?: string,
): Promise<
  Awaited<ReturnType<typeof resolveModelKeyMaterial>> & {
    connectionId: string;
    callObserver?: undefined;
  }
> {
  const plaintext = await deps.secretStore.load(row.ciphertext, row.secretId);
  const secret = parseModelSecret(plaintext);
  const method = secret.kind === "oauth" ? "oauth" : "api-key";
  if (
    !koalaPickerAdmits(
      provider,
      modelId,
      [method],
      secret.kind === "openai_compatible" ? secret.baseUrl : undefined,
    )
  )
    throw new UnavailableModelForAuthError(MODEL_PROVIDER_NOT_ALLOWED_ERROR);
  const authError = validateModelAuthAvailability(provider, modelId, plaintext);
  if (authError && authError !== UNAVAILABLE_MODEL_FOR_AUTH_MESSAGE)
    throw new UnavailableModelForAuthError(authError);
  const live =
    provider === CHATGPT_OAUTH_PROVIDER && secret.kind === "oauth" && deps.codexCatalog
      ? await codexLiveModel(deps.codexCatalog, connectionId, secret, modelId, {
          waitMs: CODEX_LIVE_RUN_WAIT_MS,
        })
      : undefined;
  if (authError && !live) throw new UnavailableModelForAuthError(authError);
  if (!(await stillAuthorized(row)))
    throw new ModelConnectionGoneError("Collegamento aziendale revocato.");
  const redact = secretValuesToRedact(secret);
  registerSecrets?.(redact);
  const stored = storedModelRunFields(deps, secret, provider, modelId, {
    defaultModel: row.modelId,
    supportsImages: row.supportsImages,
  });
  const fields = {
    ...stored,
    contextWindow: stored.contextWindow ?? live?.contextWindow,
    reasoning: live?.reasoningEfforts.length ? true : stored.reasoning,
    acceptsImages: live?.supportsImages ?? stored.acceptsImages,
    billing: "organization" as const,
    ownCredential: true as const,
    redact,
    connectionId,
  };
  if (secret.kind === "oauth") {
    if (secret.reconnectRequired)
      throw new UnavailableModelForAuthError("L’azienda deve ricollegare l’abbonamento.");
    return {
      ...fields,
      oauth: secret.credential,
      refreshOAuth: async (held, refresh) => {
        if (!(await stillAuthorized()))
          throw new ModelConnectionGoneError("Collegamento aziendale revocato.");
        const id = connectionId.slice(ORGANIZATION_MODEL_CONNECTION_PREFIX.length);
        const rotate = () =>
          deps.prisma.$transaction(
            async (tx) => {
              type Material = { secretId: string; ciphertext: string };
              const [current] = practiceId
                ? await tx.$queryRaw<
                    Material[]
                  >`SELECT * FROM koala_lock_practice_model(${scope.spaceId},${practiceId},${id})`
                : await tx.$queryRaw<
                    Material[]
                  >`SELECT c."secretId", c.ciphertext FROM organization_model_connections c WHERE c.id = ${id}
                      AND EXISTS (SELECT 1 FROM koala_company_models m WHERE m."connectionId"=c.id AND m."modelId"=${modelId}) FOR UPDATE OF c`;
              if (!current || !(await stillAuthorized()))
                throw new ModelConnectionGoneError("Collegamento aziendale revocato.");
              const opened = parseModelSecret(
                await deps.secretStore.load(current.ciphertext, current.secretId),
              );
              if (opened.kind !== "oauth" || opened.reconnectRequired)
                throw new UnavailableModelForAuthError("L’azienda deve ricollegare l’abbonamento.");
              if (
                opened.credential.access !== held.access ||
                opened.credential.refresh !== held.refresh
              )
                return opened.credential;
              const signal = AbortSignal.timeout(25_000);
              const next = await refresh(opened.credential, signal);
              if (!next) return opened.credential;
              const stored = await deps.secretStore.put(
                serializeModelSecret({ ...opened, credential: { ...next } }),
                {
                  operationId: "company-model-refresh",
                  traceId: "company-model-refresh",
                  ...scope,
                  signal,
                },
                { ephemeral: true },
              );
              if (!(await stillAuthorized()))
                throw new ModelConnectionGoneError("Collegamento aziendale revocato.");
              if (practiceId) {
                const [rotated] = await tx.$queryRaw<{ ok: boolean }[]>`
                  SELECT koala_rotate_practice_model(${scope.spaceId},${practiceId},${id},${current.secretId},${stored.id},${stored.ciphertext}) AS ok`;
                if (!rotated?.ok)
                  throw new ModelConnectionGoneError("Collegamento aziendale revocato.");
              } else {
                await tx.organizationModelConnection.update({
                  where: { id, secretId: current.secretId, grantedModels: { some: { modelId } } },
                  data: { ciphertext: stored.ciphertext, secretId: stored.id },
                });
              }
              return next;
            },
            { timeout: 30_000 },
          );
        return practiceId
          ? runAsSystem("refresh the model designated for the authorized practice", rotate)
          : readKoalaCompanyModels(
              scope,
              "rotate the granted company subscription under its database lock",
              rotate,
            );
      },
    };
  }
  const apiKey = secret.kind === "api_key" ? secret.key : secret.apiKey;
  // Compatible endpoints can authenticate with their encrypted headers or accept local requests.
  if (secret.kind === "api_key" && !apiKey?.trim())
    throw new UnavailableModelForAuthError(MISSING_MODEL_RUN_ERROR);
  return { ...fields, apiKey };
}

function storedModelRunFields(
  deps: Pick<ExecutorDeps, "mcpAllowPrivateEndpoint">,
  secret: StoredModelSecret,
  provider: string,
  modelId: string,
  credential: NonNullable<Parameters<typeof connectionModelSettings>[3]>,
) {
  const endpoint = secret.kind === "openai_compatible" ? secret : undefined;
  const apiKeySecret = secret.kind === "api_key" ? secret : undefined;
  const baseUrl = endpoint?.baseUrl;
  const allowPrivateEndpoint = baseUrl ? deps.mcpAllowPrivateEndpoint === true : undefined;
  if (baseUrl) {
    try {
      // The public gate stays with the request-time fetch guard.
      assertAllowedOpenAiCompatibleUrl(baseUrl, {
        allowPublic: true,
        allowPrivate: allowPrivateEndpoint,
      });
    } catch (error) {
      throw new UnavailableModelForAuthError((error as Error).message);
    }
  }
  const settings = connectionModelSettings(secret, provider, modelId, credential);
  cloudflareProviderEnv({
    provider,
    accountId: apiKeySecret?.accountId,
    gatewayId: apiKeySecret?.gatewayId,
  });
  return {
    baseUrl,
    headers: endpoint?.headers,
    apiProtocol: endpoint?.apiProtocol,
    allowPrivateEndpoint,
    accountId: apiKeySecret?.accountId,
    gatewayId: apiKeySecret?.gatewayId,
    projectId: apiKeySecret?.projectId,
    region: apiKeySecret?.region,
    zeroDataRetention: apiKeySecret?.zeroDataRetention,
    cacheCapabilities: secret.kind !== "oauth" ? secret.cacheCapabilities : undefined,
    acceptsImages: settings.images,
    maxImagesPerPrompt: settings.maxImagesPerPrompt,
    contextWindow: settings.contextWindow,
    maxTokens: settings.maxTokens,
    reasoning: settings.reasoning,
    thinkingLevel: settings.thinkingLevel,
  };
}

async function resolveModelKeyMaterial(
  deps: ExecutorDeps,
  userId: string,
  spaceId: string,
  credential: {
    id: string;
    secretId: string;
    provider: string;
    defaultModel?: string | null;
    thinkingLevel?: string | null;
    supportsImages?: boolean;
  } | null,
  provider: string,
  modelId: string,
  registerSecrets?: (values: string[]) => void,
  {
    requireStoredSecret = false,
    operatorFunded = false,
    adminSettings,
  }: {
    requireStoredSecret?: boolean;
    creditOfferingId?: string;
    connectionId?: string;
    operatorFunded?: boolean;
    /** The same settings snapshot used to choose the deployment fallback. */
    adminSettings?: SavedDeploymentModel | null;
  } = {},
): Promise<{
  apiKey?: string;
  accountId?: string;
  gatewayId?: string;
  projectId?: string;
  region?: string;
  zeroDataRetention?: boolean;
  baseUrl?: string;
  apiProtocol?: AgentRunRequest["model"]["apiProtocol"];
  headers?: Record<string, string>;
  allowPrivateEndpoint?: boolean;
  cacheCapabilities?: AgentRunRequest["model"]["cacheCapabilities"];
  contextWindow?: number;
  reasoning?: boolean;
  /** The level for runs that pick none: the model's own, else its connection's for that model. */
  thinkingLevel?: string | null;
  maxTokens?: number;
  acceptsImages?: boolean;
  maxImagesPerPrompt?: number;
  oauth?: AgentModelOAuthCredential;
  persistOAuth?: (credential: AgentModelOAuthCredential) => Promise<void>;
  refreshOAuth?: NonNullable<NonNullable<AgentRunRequest["model"]["oauth"]>["refresh"]>;
  retireOAuth?: (
    reason: ModelCredentialRetireReason,
    detail?: string,
    failed?: ModelCredentialFailedState,
  ) => Promise<boolean | undefined>;
  /** The key is the user's own stored connection, not the deployment's. */
  ownCredential?: true;
  billing?: ModelBilling;
  redact: string[];
}> {
  if (credential) {
    if (canonicalPiProviderId(credential.provider) !== canonicalPiProviderId(provider))
      throw new UnavailableModelForAuthError("Model connection does not match provider");
    if (!modelProviderAllowed(modelProviderAllowlist(), credential.provider))
      throw new UnavailableModelForAuthError(MODEL_PROVIDER_NOT_ALLOWED_ERROR);
    return withModelCredentialLock(credential.secretId, async () => {
      const row = await deps.prisma.secret.findFirst({
        where: { id: credential.secretId, userId, spaceId: null },
      });
      if (!row) {
        throw new ModelConnectionGoneError(
          "La connessione salvata per questo modello non è più disponibile.",
        );
      }
      const plaintext = await deps.secretStore.load(row.ciphertext, row.id);
      registerSecrets?.(secretValuesToRedact(parseModelSecret(plaintext)));
      const retire = retireToReconnectMarker(
        deps.prisma,
        deps.secretStore,
        { userId, spaceId },
        credential,
      );
      const resolveAuth = () =>
        resolveStoredModelAuth(
          deps.prisma,
          deps.secretStore,
          { userId, spaceId },
          credential,
          plaintext,
          credential.provider,
        );
      let resolved: Awaited<ReturnType<typeof resolveAuth>> | undefined;
      let liveCodex: Awaited<ReturnType<typeof codexLiveModel>> | undefined;
      const authError = validateModelAuthAvailability(provider, modelId, plaintext);
      if (authError) {
        // A statically excluded Codex model may still run when the backend's
        // per-account catalog lists it for this credential. The catalog path
        // never refreshes or writes credentials, so resolve inside this lock
        // first — rotating a stale token the way any run would — then ask.
        if (deps.codexCatalog && parseModelSecret(plaintext).kind === "oauth") {
          resolved = await resolveAuth();
          liveCodex = await codexLiveModel(deps.codexCatalog, userId, resolved.secret, modelId, {
            waitMs: CODEX_LIVE_RUN_WAIT_MS,
          });
        }
        if (!liveCodex) throw new UnavailableModelForAuthError(authError);
      }
      resolved ??= await resolveAuth();
      if (
        !liveCodex &&
        deps.codexCatalog &&
        provider === CHATGPT_OAUTH_PROVIDER &&
        resolved.secret.kind === "oauth"
      ) {
        liveCodex = await codexLiveModel(deps.codexCatalog, userId, resolved.secret, modelId, {
          waitMs: CODEX_LIVE_RUN_WAIT_MS,
        });
      }
      assertCompatibleModelEnabled(credential, resolved.secret, modelId);
      const oauth = resolved.secret.kind === "oauth" ? resolved.secret.credential : undefined;
      const fields = storedModelRunFields(deps, resolved.secret, provider, modelId, credential);
      // The live catalog can describe models absent from the bundled catalog.
      return {
        ...fields,
        apiKey: resolved.apiKey,
        contextWindow: fields.contextWindow ?? liveCodex?.contextWindow,
        reasoning: liveCodex?.reasoningEfforts.length ? true : fields.reasoning,
        thinkingLevel: savedThinkingLevel(
          fields.thinkingLevel,
          { modelId: credential.defaultModel, thinkingLevel: credential.thinkingLevel },
          modelId,
        ),
        acceptsImages: liveCodex?.supportsImages ?? fields.acceptsImages,
        oauth,
        persistOAuth: oauth
          ? persistRefreshedModelCredential(
              deps.prisma,
              deps.secretStore,
              { userId, spaceId },
              credential.secretId,
            )
          : undefined,
        refreshOAuth: oauth
          ? refreshStoredModelCredential(
              deps.prisma,
              deps.secretStore,
              { userId, spaceId },
              credential,
              credential.provider,
            )
          : undefined,
        retireOAuth: retire,
        ownCredential: true,
        billing: modelBilling({ secret: resolved.secret }),
        redact: [...secretValuesToRedact(resolved.secret), resolved.apiKey].filter(
          (value): value is string => Boolean(value),
        ),
      };
    });
  }
  if (requireStoredSecret)
    throw new ModelConnectionGoneError(
      "La connessione salvata per questo modello non è più disponibile.",
    );
  if (modelCreditOfferings() && !operatorFunded) {
    if (!(await modelCreditBillingEnabled(deps)))
      throw new UnavailableModelForAuthError(MISSING_MODEL_RUN_ERROR);
    // Credits a member chose follow the allowlist like their own connections do.
    if (!modelProviderAllowed(modelProviderAllowlist(), provider))
      throw new UnavailableModelForAuthError(MODEL_PROVIDER_NOT_ALLOWED_ERROR);
    const material = await approvedModelCreditMaterial(
      deps.prisma,
      deps.secretStore,
      provider,
      modelId,
    );
    registerSecrets?.(material!.redact);
    return material!;
  }
  cloudflareProviderEnv({ provider });
  const admin = !operatorFunded && matchingAdminDeploymentModel(adminSettings, provider, modelId);
  if (
    !operatorFunded &&
    !credential &&
    adminSettings?.deploymentModelCredentialCipher &&
    adminSettings.deploymentModelProvider === provider &&
    adminSettings.deploymentModelId === modelId &&
    !admin &&
    !(await modelCreditBillingEnabled(deps))
  )
    throw new ModelConnectionGoneError("La connessione dell’installazione non è più disponibile.");
  return {
    apiKey:
      admin && !(await modelCreditBillingEnabled(deps))
        ? await loadAdminDeploymentModelKey(deps.secretStore, admin.cipher)
        : operatorModelKey(deps, provider),
    redact: [],
  };
}

/**
 * Translate resolved credentials and capabilities consistently for every run path. A run that
 * chose no thinking level runs at the model's own, else its connection's for that model.
 */
export function resolvedModelRunFields(
  resolved: Awaited<ReturnType<typeof resolveModelKey>>,
  thinkingLevel?: string | null,
): Omit<AgentRunRequest["model"], "provider" | "id"> {
  return {
    connectionId: resolved.connectionId,
    billing: resolved.billing,
    apiKey: resolved.oauth ? undefined : resolved.apiKey,
    callObserver: resolved.callObserver,
    ...(resolved.accountId ? { accountId: resolved.accountId } : {}),
    ...(resolved.gatewayId ? { gatewayId: resolved.gatewayId } : {}),
    ...(resolved.projectId ? { projectId: resolved.projectId } : {}),
    ...(resolved.region ? { region: resolved.region } : {}),
    ...(resolved.zeroDataRetention ? { zeroDataRetention: true } : {}),
    baseUrl: resolved.baseUrl,
    apiProtocol: resolved.apiProtocol,
    headers: resolved.headers,
    allowPrivateEndpoint: resolved.allowPrivateEndpoint,
    cacheCapabilities: resolved.cacheCapabilities,
    contextWindow: resolved.contextWindow,
    reasoning: resolved.reasoning,
    maxTokens: resolved.maxTokens,
    acceptsImages: resolved.acceptsImages,
    maxImagesPerPrompt: resolved.maxImagesPerPrompt,
    thinkingLevel: (thinkingLevel ??
      resolved.thinkingLevel ??
      null) as AgentRunRequest["model"]["thinkingLevel"],
    oauth: resolved.oauth
      ? {
          credential: resolved.oauth,
          persist: resolved.persistOAuth,
          refresh: resolved.refreshOAuth,
          retire: resolved.retireOAuth,
        }
      : undefined,
  };
}

/**
 * A role row's model on its own connection, or on the deployment's for its funded provider.
 * The connection is returned with the key so a run can record which one served it.
 */
export async function resolveConnectedModelKey(
  deps: ExecutorDeps,
  scope: { userId: string; spaceId: string },
  provider: string,
  modelId: string,
  registerSecrets?: (values: string[]) => void,
  _requireStoredSecret = false,
  credentialId?: string,
): Promise<{
  credential: Awaited<ReturnType<typeof findConnectedModelCredential>>;
  resolved: Awaited<ReturnType<typeof resolveModelKey>>;
}> {
  // Before validation, which can probe a stored connection's live catalog: a refused
  // provider is not contacted, and its refusal is not replaced by a failed probe.
  if (!modelProviderAllowed(modelProviderAllowlist(), provider)) {
    throw new UnavailableModelForAuthError(MODEL_PROVIDER_NOT_ALLOWED_ERROR);
  }
  if (credentialId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX))
    return {
      credential: null,
      resolved: await resolveOrganizationModelKey(
        deps,
        scope,
        credentialId,
        provider,
        modelId,
        registerSecrets,
      ),
    };
  if (credentialId)
    throw new ModelConnectionGoneError("Seleziona un modello collegato dall’azienda.");
  const connected = await companyModelForChoice(deps.prisma, scope, provider, modelId);
  if (!connected)
    throw new ModelConnectionGoneError("Manca un collegamento aziendale per questo modello.");
  return {
    credential: null,
    resolved: await resolveOrganizationModelKey(
      deps,
      scope,
      connected,
      provider,
      modelId,
      registerSecrets,
    ),
  };
}

export async function resolveConnectedRunModel(
  deps: ExecutorDeps,
  scope: { userId: string; spaceId: string },
  provider: string,
  modelId: string,
  registerSecrets?: (values: string[]) => void,
  requireStoredSecret = false,
  /** A fallback's own effort from its role list. */
  thinkingLevel?: string | null,
  /** The connection a role row is pinned to. */
  credentialId?: string,
): Promise<AgentRunRequest["model"]> {
  const { resolved } = await resolveConnectedModelKey(
    deps,
    scope,
    provider,
    modelId,
    registerSecrets,
    requireStoredSecret,
    credentialId,
  );
  return {
    provider,
    id: modelId,
    ...(credentialId ? { connectionId: credentialId } : {}),
    ...resolvedModelRunFields(resolved, thinkingLevel),
  };
}

export async function resolveRunModel(
  deps: ExecutorDeps,
  scope: {
    userId: string;
    spaceId: string;
    botId?: string;
  },
): Promise<AgentRunRequest["model"]> {
  // The bot chooses a model. Its connection must belong to this company.
  const override = scope.botId
    ? await deps.prisma.bot.findFirst({
        where: { id: scope.botId, spaceId: scope.spaceId },
        select: { modelProvider: true, modelId: true, thinkingLevel: true },
      })
    : null;
  const [main, settings] = await Promise.all([
    resolveMemberMainModel(deps, scope),
    deps.prisma.deploymentSettings.findUnique({
      where: { id: "default" },
    }),
  ]);
  const selected = selectConfiguredModel({
    override,
    overrideCredential: null,
    main,
    hostedProvider: (await modelCreditBillingEnabled(deps))
      ? resolveDeploymentModel().provider
      : undefined,
    defaults: {
      settings,
      deployment: deps.deploymentModelConfigured ? resolveDeploymentModel() : null,
    },
  });
  const { credential, thinkingLevel } = selected;
  let { provider, id } = selected;
  if (!provider || !id) {
    const runtimeFallback = runtimeFallbackModel(deps.runtime);
    provider ??= runtimeFallback?.provider;
    id ??= runtimeFallback?.id ?? null;
  }
  if (!provider || !id) throw new Error(MISSING_MODEL_RUN_ERROR);
  // The key is resolved for the provider that won above, not before it is known.
  const resolved = await resolveModelKey(
    deps,
    scope.userId,
    scope.spaceId,
    credential,
    provider,
    id,
    undefined,
    {
      adminSettings: settings,
      connectionId: selected.connectionId,
      creditOfferingId: creditOfferingFromConnectionId(selected.connectionId),
      requireStoredSecret: Boolean(
        selected.connectionId && !creditOfferingFromConnectionId(selected.connectionId),
      ),
    },
  );
  return {
    provider,
    id,
    ...resolvedModelRunFields(resolved, thinkingLevel),
  };
}
