import { implement, ORPCError } from "@orpc/server";
import type { SecretStore } from "@rakazo/adapter-kit";
import { SecretStoreUnavailableError } from "@rakazo/adapter-kit";
import type { CatalogReads } from "@rakazo/adapters";
import {
  adminDeploymentModel,
  allowedModelProviderCatalog,
  applyCodexLiveCatalog,
  applyProviderLiveCatalog,
  approvedModelCreditCatalogEntry,
  approvedModelCreditSeesImages,
  assertModelProviderAllowed,
  assertUpstreamModelProviderAllowed,
  availableModelCreditOfferings,
  CHATGPT_OAUTH_PROVIDER,
  CodexCatalogCache,
  codexLiveCatalogsForSpace,
  connectedModelSeesImages,
  connectionServesModel,
  createFaviconResolver,
  decisionModelCatalog,
  deploymentModelRole,
  deploymentPaysForReview,
  findConnectedModelCredential,
  hasHostedModelCredits,
  hasReadyModelCredential,
  hiddenCatalogModel,
  isAutoReviewCheckerConfigured,
  kickModelCredentialRefresh,
  koalaModelChoiceError,
  listAvailablePiCatalog,
  McpOAuthBroker,
  modelCredentialAuthKindsForSpace,
  modelCreditOfferings,
  modelProviderPolicy,
  offeredCatalog,
  providerCatalogCache,
  providerLiveCatalogsForSpace,
  runsOnHostedCredits,
  savedCatalogSelections,
  scriptedCatalogEntry,
  spaceCanRunCatalogModel,
  validateConnectedModelChoice,
  validateCreditOfferingChoice,
  validateStoredModelAuth,
  withLiveModelSettings,
  withXaiSubscriptionModels,
} from "@rakazo/adapters";
import type {
  Actor,
  ModelCatalogEntry,
  ModelRole,
  ModelRoleChoice,
  ModelRoleSettings,
  ModelRoleView,
  SettingsScope,
} from "@rakazo/contracts";
import {
  appContract,
  canonicalPiProviderId,
  hasLab,
  MODEL_PROVIDER_NOT_ALLOWED_MESSAGE,
  modelRoleChoiceKey,
  modelSupportsRole,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "@rakazo/contracts";
import { BRAND_NAME } from "@rakazo/contracts/brand";
import {
  appliedModelRole,
  createGroupRepos,
  createRepos,
  IsolationError,
  recordSecurityEvent,
  runAsTenant,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { procedureSecurityEvent } from "../auth/security-audit.js";
import { createAgentImportServices } from "../bots/agent-import-services.js";
import { createAgentSkillsService } from "../bots/agent-skills.js";
import { createBotRemoval } from "../bots/bot-removal.js";
import { rosterChangeFor } from "../bots/roster-procedures.js";
import { createTaughtSkillsService } from "../bots/taught-skills.js";
import { guardConsultantRpc } from "../consultant-access.js";
import { createMcpServers } from "../integrations/mcp-servers.js";
import { koalaAccessRpcGuard } from "../koala-access-guard.js";
import { createModelConnector, prepareAllowedThinkingLevels } from "../models/model-credentials.js";
import type { RouterDeps } from "../router.js";
import { createRoutineAnnouncer } from "../routines/routines.js";
import { spaceChangesFor } from "../spaces/space-change-procedures.js";
import {
  ModelCreditOfferingUnavailableError,
  UnsupportedThinkingLevelError,
} from "./model-role-errors.js";
import { deploymentModelAccess, meDto } from "./shared.js";

/**
 * Runs an authenticated procedure with row-level security scoped to the actor's
 * Space. A streamed result is read after the procedure returns, so each step of
 * its iterator re-enters the same scope.
 */
export async function asTenant<T extends { output: unknown }>(
  actor: Actor,
  next: () => T | PromiseLike<T>,
): Promise<T> {
  const result = await runAsTenant(actor, next);
  const output = result.output;
  if (!output || typeof output !== "object" || !(Symbol.asyncIterator in output)) return result;
  const iterator = output as AsyncIterator<unknown> & AsyncIterable<unknown>;
  const scoped: AsyncIterableIterator<unknown> = {
    next: (...args) => koalaStreamNotFound(runAsTenant(actor, () => iterator.next(...args))),
    return: (value) =>
      runAsTenant(actor, () => iterator.return?.(value) ?? { done: true as const, value }),
    throw: (error) =>
      runAsTenant(actor, () => (iterator.throw ? iterator.throw(error) : Promise.reject(error))),
    [Symbol.asyncIterator]() {
      return scoped;
    },
  };
  return { ...result, output: scoped };
}

/**
 * Koala fork, altro spazio (21/11/2026): a stream has already answered 200 when its first step
 * looks the chat up, past the RPC error translation. Another space's chat, or a person's private
 * chat, then said «Internal server error»; like every other call it now says «not found».
 */
function koalaStreamNotFound<T>(step: Promise<T>): Promise<T> {
  return step.catch((error: unknown) => {
    if (error instanceof IsolationError)
      throw new ORPCError("NOT_FOUND", { message: error.message, cause: error });
    throw error;
  });
}

export function createRouterContext(deps: RouterDeps) {
  const base = implement(appContract).$context<{
    actor: Actor | null;
    /** The signed-in session, so a push token ends with the session that registered it. */
    sessionId?: string;
    nativeSessionId?: string;
    signal?: AbortSignal;
    /** Re-runs the request's auth so a long-lived stream notices sign-out and revocation. */
    stillAuthorized?: () => Promise<boolean>;
  }>();
  const os = base.use(async ({ context, path, next }) => {
    await guardConsultantRpc(deps.prisma, context.actor?.userId, path);
    return next();
  });
  const repos = createRepos(deps.prisma, {
    phoneCallsEnabled: deps.env?.phoneCallsEnabled,
    phoneCallRingSeconds: deps.env?.phoneCallRingSeconds,
  });
  const onboardingDeps = { prisma: deps.prisma, events: deps.events, connectors: deps.connectors };
  const mcpOAuth = deps.mcpOAuth ?? new McpOAuthBroker(deps.prisma, deps.secrets);
  const {
    mcpAwaitsOAuth,
    probeMcpServer,
    beginMcpProbe,
    removeMcpServerInTransaction,
    prepareMcpServer,
    insertMcpServer,
    announceMcpServer,
  } = createMcpServers(deps, mcpOAuth);
  const announceRoutine = createRoutineAnnouncer(deps);
  const codexCatalog = deps.codexCatalog ?? new CodexCatalogCache();
  const { verifyModelConnection, connectModelCredential } = createModelConnector(
    deps,
    codexCatalog,
  );
  const favicons = deps.favicons ?? createFaviconResolver();
  const refreshExpiredCredential =
    deps.refreshExpiredModelCredential ??
    ((scope: { userId: string; spaceId: string }, secretId: string, provider: string) =>
      kickModelCredentialRefresh(deps.prisma, deps.secrets, scope, secretId, provider));
  const botModelValidation = (actor: Actor) => ({
    prisma: deps.prisma,
    secretStore: deps.secrets,
    codexCatalog,
    refreshExpiredCredential,
    hostedProvider: deps.billing?.modelCreditsEnabled ? deps.env.defaultProvider : undefined,
    defaultModel: async () => {
      const me = await meDto(deps, actor);
      return { provider: me.defaultProvider, model: me.defaultModel };
    },
  });
  const removeBot = createBotRemoval(deps, repos);
  const agentImportServices = createAgentImportServices({
    deps,
    repos,
    codexCatalog,
    verifyModelConnection,
    botModelValidation,
    prepareMcpServer,
    insertMcpServer,
    announceRoutine,
  });
  // The scripted fixture only exists to drive the scripted runtime; a real runtime
  // cannot execute it, so it stays out of the user-facing catalog otherwise.
  const chatCatalog = async (actor: Actor, secrets: Pick<SecretStore, "load"> = deps.secrets) => {
    const catalog = await catalogForSpace(actor, secrets);
    return allowedModelProviderCatalog(
      deps.env.agentRuntime === "scripted" ? [...catalog, scriptedCatalogEntry] : catalog,
      deps.env.deploymentModelConfigured ? deps.env.defaultProvider : undefined,
    );
  };
  const catalogForSpace = async (actor: Actor, secrets: Pick<SecretStore, "load">) => {
    const auth = await modelCredentialAuthKindsForSpace(
      deps.prisma,
      secrets,
      actor,
      deps.billing?.modelCreditsEnabled ? deps.env.defaultProvider : undefined,
    );
    const available = listAvailablePiCatalog(auth.byProvider, auth.byModel);
    const [live, providerLive] = await Promise.all([
      codexLiveCatalogsForSpace(deps.prisma, secrets, actor, auth, codexCatalog, {
        // An expired bearer yields no catalog this round; kick the runtime's
        // locked refresh so the next read can see the account's real list.
        onExpiredToken: (secretId) =>
          refreshExpiredCredential(actor, secretId, CHATGPT_OAUTH_PROVIDER),
      }),
      providerLiveCatalogsForSpace(
        deps.prisma,
        secrets,
        actor,
        auth,
        deps.providerCatalog ?? providerCatalogCache,
      ),
    ]);
    const codexMerged = live.size > 0 ? applyCodexLiveCatalog(available, auth, live) : available;
    let selected = providerLive.size
      ? await savedCatalogSelections(deps.prisma, actor.userId)
      : undefined;
    const merged = withLiveModelSettings(
      auth,
      applyProviderLiveCatalog(codexMerged, auth, providerLive, selected),
    );
    // A connected provider's saved choice stays listed after new users stop being offered it.
    if (
      !selected &&
      merged.some(
        (entry) =>
          (auth.byProvider[entry.provider] ||
            auth.byModel[entry.provider] ||
            entry.provider === auth.managedProvider) &&
          (hiddenCatalogModel(entry) || !spaceCanRunCatalogModel(auth, entry)),
      )
    )
      selected = await savedCatalogSelections(deps.prisma, actor.userId);
    // A saved choice stays listed so its role can still be edited; its runs ask for a key.
    return offeredCatalog(merged, selected)
      .filter(
        (entry) =>
          spaceCanRunCatalogModel(auth, entry) || selected?.has(`${entry.provider}:${entry.id}`),
      )
      .map((entry) =>
        entry.provider === auth.managedProvider
          ? {
              ...entry,
              managed: true,
              billing: runsOnHostedCredits(auth, entry)
                ? `Uses ${BRAND_NAME} credits`
                : entry.billing,
            }
          : entry,
      );
  };

  // Shown where a member chose no model, so the list names what actually runs and whether
  // the deployment pays for it.
  const deploymentDefault = async (
    actor: Actor,
    role: ModelRole,
  ): Promise<Pick<ModelRoleView, "deploymentPrimary" | "deploymentIncluded">> => {
    if (role === "main") {
      const settings = await deps.prisma.deploymentSettings.findUnique({
        where: { id: "default" },
      });
      if (!deps.env.deploymentModelConfigured && !adminDeploymentModel(settings))
        return { deploymentPrimary: null };
      const access = await bestEffort(
        "read main model default funding",
        deploymentModelAccess(deps, actor, settings),
      );
      return {
        deploymentPrimary: access?.hasDeployment
          ? deploymentModelRole(role, {
              settings,
              deployment: { provider: deps.env.defaultProvider, model: deps.env.defaultModel },
            }).primary
          : null,
      };
    }
    const creditsEnabled = deps.billing?.modelCreditsEnabled === true;
    let deploymentPrimary = deploymentModelRole(role, {
      includedApproval: creditsEnabled,
    }).primary;
    if (
      role === "approval" &&
      deploymentPrimary &&
      !isAutoReviewCheckerConfigured({
        checker: { provider: deploymentPrimary.provider, model: deploymentPrimary.modelId },
      })
    ) {
      try {
        const ready = await hasReadyModelCredential(
          deps.prisma,
          deps.secrets,
          actor,
          deploymentPrimary.provider,
          deploymentPrimary.modelId,
          { codexCatalog, allowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint },
        );
        if (!ready) deploymentPrimary = null;
      } catch (error) {
        if (!(error instanceof SecretStoreUnavailableError)) throw error;
        await bestEffort("read approval model default", Promise.reject(error));
        // Approval availability is advisory, so a temporary outage can omit the default.
        deploymentPrimary = null;
      }
    }
    return role === "approval" &&
      deploymentPrimary &&
      deploymentPaysForReview(
        { provider: deploymentPrimary.provider, model: deploymentPrimary.modelId },
        creditsEnabled,
      )
      ? { deploymentPrimary, deploymentIncluded: true }
      : { deploymentPrimary };
  };
  /**
   * The main role also says whether its model reads images where runs use it, so settings
   * offer a computer-use model when screen work needs one. Left out when it cannot be told.
   */
  const withImageInput = async (
    actor: Actor,
    role: ModelRole,
    view: ModelRoleView,
  ): Promise<ModelRoleView> => {
    const choice = role === "main" ? (view.primary ?? view.deploymentPrimary) : null;
    if (!choice) return view;
    try {
      const [credential, catalog] = await Promise.all([
        // The deployment's model runs on the deployment's key, never a member's connection.
        view.primary
          ? findConnectedModelCredential(
              deps.prisma,
              deps.secrets,
              actor,
              choice.provider,
              choice.modelId,
              { credentialId: choice.credentialId },
            )
          : null,
        // Only an account-listed model needs the live catalog; the rest are known offline.
        canonicalPiProviderId(choice.provider) === CHATGPT_OAUTH_PROVIDER ? chatCatalog(actor) : [],
      ]);
      const entry = catalog.find(
        (entry) =>
          entry.provider === canonicalPiProviderId(choice.provider) && entry.id === choice.modelId,
      );
      const seesImages = await connectedModelSeesImages(
        { prisma: deps.prisma, secretStore: deps.secrets },
        actor.userId,
        choice.provider,
        choice.modelId,
        credential,
        entry?.images,
      );
      return { ...view, seesImages };
    } catch {
      return view;
    }
  };
  const catalogSecretReader = (): Pick<SecretStore, "load"> => {
    // Catalog assembly first reads the connection kind, then consults its catalog.
    // Reuse that exact secret copy for this request, including concurrent provider reads.
    const copies = new Map<string, { ref: string; value: Promise<string> }>();
    return {
      load(ref, context) {
        if (typeof context !== "string") return deps.secrets.load(ref, context);
        const prior = copies.get(context);
        if (prior?.ref === ref) return prior.value;
        const value = deps.secrets.load(ref, context);
        copies.set(context, { ref, value });
        return value;
      },
    };
  };
  const modelRoleCatalog = async (
    actor: Actor,
    role?: ModelRole,
    secrets = catalogSecretReader(),
  ): Promise<ModelCatalogEntry[]> => {
    const catalog = await chatCatalog(actor, secrets);
    if (!role) return withServingConnections(actor, catalog, secrets);
    const decisions = role === "approval" ? decisionModelCatalog() : [];
    const managedProviders = new Set(
      catalog.filter((entry) => "managed" in entry && entry.managed).map((entry) => entry.provider),
    );
    const connected = await withServingConnections(
      actor,
      allowedModelProviderCatalog(
        [
          ...catalog,
          ...decisions.map((entry) => ({
            ...entry,
            managed: managedProviders.has(entry.provider),
          })),
        ],
        deps.env.deploymentModelConfigured ? deps.env.defaultProvider : undefined,
      ).filter((entry) => modelSupportsRole(entry, role)),
      secrets,
    );
    return connected.filter((entry) => modelSupportsRole(entry, role));
  };
  /**
   * The space's catalog merges what any of a provider's connections can run. Where two
   * accounts differ (one ChatGPT plan lists a model the other does not), each entry names
   * the connections that can run it.
   */
  const withServingConnections = async (
    actor: Actor,
    catalog: ModelCatalogEntry[],
    secrets: Pick<SecretStore, "load">,
  ): Promise<ModelCatalogEntry[]> => {
    const connections = await deps.prisma.userModelCredential.findMany({
      where: { userId: actor.userId },
      select: { id: true, provider: true, secretId: true },
    });
    // Every entry checks the same connections, so their rows are read once for the whole list.
    const requestServingDeps = { ...servingDeps, secretStore: secrets, reads: new Map() };
    const byProvider = new Map<string, typeof connections>();
    for (const connection of connections) {
      const provider = canonicalPiProviderId(connection.provider);
      byProvider.set(provider, [...(byProvider.get(provider) ?? []), connection]);
    }
    const scoped = await Promise.all(
      catalog.map(async (entry) => {
        const owners = byProvider.get(canonicalPiProviderId(entry.provider)) ?? [];
        // Funded models run on the deployment's key, whichever connection is chosen, and
        // decision models run through the provider's decisions API on any of its keys.
        if (
          owners.length < 2 ||
          entry.placeholder ||
          entry.protocol === "decisions" ||
          ("managed" in entry && entry.managed)
        )
          return entry;
        const serving: string[] = [];
        for (const owner of owners)
          if (
            await connectionServesModel(
              requestServingDeps,
              actor.userId,
              owner,
              entry.provider,
              entry.id,
            )
          )
            serving.push(owner.id);
        return serving.length === owners.length ? entry : { ...entry, credentialIds: serving };
      }),
    );
    return withXaiSubscriptionModels(
      deps.prisma,
      secrets,
      actor.userId,
      connections,
      scoped,
      deps.providerCatalog ?? providerCatalogCache,
      (secretId, ciphertext) => {
        const owner =
          ciphertext && connections.find((connection) => connection.secretId === secretId);
        if (owner && ciphertext) {
          kickModelCredentialRefresh(deps.prisma, deps.secrets, actor, secretId, "xai", {
            rejected: { credentialId: owner.id, ciphertext },
          });
        } else refreshExpiredCredential(actor, secretId, "xai");
      },
    );
  };
  const servingDeps = { prisma: deps.prisma, secretStore: deps.secrets, codexCatalog };
  /** The connection serving each choice (null when deployment-managed), the one runs use. */
  const validateRoleChoices = async (
    actor: Actor,
    role: ModelRole,
    patch: Partial<ModelRoleSettings>,
    scope?: SettingsScope,
  ): Promise<void> => {
    const choices = [...(patch.primary ? [patch.primary] : []), ...(patch.backups ?? [])];
    // An old funded choice can be displayed or removed, but cannot be selected for a new save.
    if (choices.some((choice) => choice.creditOfferingId))
      throw new ModelCreditOfferingUnavailableError();
    let savedBackups: Set<string> | undefined;
    if (choices.length === 0) return;
    const catalog = await modelRoleCatalog(actor, role);
    for (const choice of choices) {
      assertUpstreamModelProviderAllowed(choice.provider);
      const entry = catalog.find(
        (entry) =>
          entry.provider === canonicalPiProviderId(choice.provider) && entry.id === choice.modelId,
      );
      // A row pinned to a connection runs only there, never on the deployment's.
      const resolution = { credentialId: choice.credentialId };
      const credential = await findConnectedModelCredential(
        deps.prisma,
        deps.secrets,
        actor,
        choice.provider,
        choice.modelId,
        resolution,
      );
      // A managed choice stores configuration, not a credit reservation. Runtime checks
      // funding and ignores disabled personal credentials before choosing deployment auth.
      if (modelProviderPolicy() && credential && !(entry?.managed && !choice.credentialId)) {
        const authError = await validateStoredModelAuth(
          deps.prisma,
          deps.secrets,
          actor.userId,
          credential.secretId,
          choice.provider,
          choice.modelId,
        );
        if (authError === MODEL_PROVIDER_NOT_ALLOWED_MESSAGE)
          throw new ORPCError("BAD_REQUEST", { message: authError });
      }
      // Computer mode runs only on the member's own connections.
      if (
        !credential &&
        (role === "computer" ||
          choice.credentialId ||
          !(entry && "managed" in entry && entry.managed))
      )
        throw new ORPCError("BAD_REQUEST", { message: "Connect that model provider first" });
      // Another account of the provider listing the model does not make it run on this one;
      // the catalog names the connections that can, as the picker shows.
      const isGrok = canonicalPiProviderId(choice.provider) === "xai";
      if (
        isGrok &&
        credential &&
        (!entry || (entry.credentialIds && !entry.credentialIds.includes(credential.id)))
      ) {
        // A retired backup may stay on its original connection when another row changes.
        if (patch.backups?.includes(choice)) {
          savedBackups ??= new Set(
            (await appliedModelRole(deps.prisma, actor, role, scope)).backups.map(
              modelRoleChoiceKey,
            ),
          );
          if (savedBackups.has(modelRoleChoiceKey(choice))) continue;
        }
        throw new ORPCError("BAD_REQUEST", {
          message: "That model is not available for this connection",
        });
      }
      if (
        credential &&
        choice.credentialId &&
        entry?.credentialIds &&
        !entry.credentialIds.includes(credential.id)
      )
        throw new ORPCError("BAD_REQUEST", {
          message: "That model is not available for this connection",
        });
      if (
        role === "computer" &&
        !(await connectedModelSeesImages(
          { prisma: deps.prisma, secretStore: deps.secrets },
          actor.userId,
          choice.provider,
          choice.modelId,
          credential,
          entry?.images,
        ))
      )
        throw new ORPCError("BAD_REQUEST", { message: "Choose a model that can see images" });
      if (choice.thinkingLevel) {
        const { allowed } = await prepareAllowedThinkingLevels(
          deps,
          actor,
          choice.provider,
          choice.modelId,
          resolution,
        );
        if (allowed && !allowed.includes(choice.thinkingLevel))
          throw new ORPCError("BAD_REQUEST", {
            message: `Thinking level must be one of: ${allowed.join(", ")}`,
          });
      }
      if (entry && !entry.placeholder && choice.provider !== OPENAI_COMPATIBLE_PROVIDER_ID)
        continue;
      const error = await validateConnectedModelChoice(
        deps.prisma,
        deps.secrets,
        actor,
        choice.provider,
        choice.modelId,
        resolution,
      );
      if (error || choice.provider !== OPENAI_COMPATIBLE_PROVIDER_ID)
        throw new ORPCError("BAD_REQUEST", {
          message:
            error ??
            // Koala fork: say why when Koala Gateway is what leaves the model out.
            koalaModelChoiceError(choice.provider, choice.modelId) ??
            "That model is not available for this connection",
        });
    }
  };
  const groupRepos = createGroupRepos(deps.prisma);
  const taughtSkills = createTaughtSkillsService({
    prisma: deps.prisma,
    events: deps.events,
    jobs: deps.jobs,
    sandbox: deps.sandbox,
    home: deps.home,
    dataDir: deps.dataDir,
  });
  const agentSkills = createAgentSkillsService(deps.prisma, deps.events);

  const signedIn = base.middleware(async ({ context, next }) => {
    const actor = context.actor;
    if (!actor) throw new ORPCError("UNAUTHORIZED");
    return asTenant(actor, () => next({ context: { ...context, actor } }));
  });

  const authed = os.use(signedIn).use(async ({ context, next, path }, input) => {
    await koalaAccessRpcGuard(deps.prisma, context.actor, path, input);
    const result = await next();
    const event = procedureSecurityEvent(path, input, context.actor);
    if (event) await recordSecurityEvent(event);
    const rosterChange = rosterChangeFor(path, context.actor, input, result.output);
    if (rosterChange) void deps.events?.publishRosterChange?.(rosterChange);
    for (const kind of spaceChangesFor(path))
      void deps.events?.publishSpaceChange?.(context.actor.spaceId, kind);
    return result;
  });

  const callsEnabled = authed.use(async ({ next }) => {
    if (!deps.env?.phoneCallsEnabled) throw new ORPCError("NOT_FOUND");
    return next();
  });

  const boardEnabled = authed.use(async ({ context, next }) => {
    if (deps.env?.deploymentLabs?.includes("board")) return next();
    const user = await deps.prisma.user.findUnique({
      where: { id: context.actor.userId },
      select: { labs: true },
    });
    if (!hasLab(user?.labs, "board")) throw new ORPCError("NOT_FOUND");
    return next();
  });
  const ticketDeps = {
    prisma: deps.prisma,
    onTicketChange: deps.ticketChanges,
  };

  return {
    deps,
    os,
    repos,
    onboardingDeps,
    mcpOAuth,
    mcpAwaitsOAuth,
    probeMcpServer,
    beginMcpProbe,
    removeMcpServerInTransaction,
    prepareMcpServer,
    insertMcpServer,
    announceMcpServer,
    announceRoutine,
    codexCatalog,
    connectModelCredential,
    favicons,
    refreshExpiredCredential,
    botModelValidation,
    removeBot,
    agentImportServices,
    chatCatalog,
    withServingConnections,
    deploymentDefault,
    withImageInput,
    modelRoleCatalog,
    catalogSecretReader,
    validateRoleChoices,
    groupRepos,
    taughtSkills,
    agentSkills,
    authed,
    callsEnabled,
    boardEnabled,
    ticketDeps,
  };
}

export type RouterContext = ReturnType<typeof createRouterContext>;
