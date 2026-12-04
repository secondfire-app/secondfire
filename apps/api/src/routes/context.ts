import { implement, ORPCError } from "@orpc/server";
import type { SecretStore } from "@rakazo/adapter-kit";
import { SecretStoreUnavailableError } from "@rakazo/adapter-kit";
import {
  assertUpstreamModelProviderAllowed,
  CodexCatalogCache,
  createFaviconResolver,
  decisionModelCatalog,
  deploymentModelRole,
  kickModelCredentialRefresh,
  listPiCatalog,
  loadChatModelConnections,
  McpOAuthBroker,
  memberOrganizationMainModel,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  providerCatalogCache,
} from "@rakazo/adapters";
import type {
  Actor,
  ModelCatalogEntry,
  ModelRole,
  ModelRoleSettings,
  ModelRoleView,
} from "@rakazo/contracts";
import {
  appContract,
  canonicalPiProviderId,
  hasLab,
  KOALA_ORGANIZATION_SHARING_READY,
  modelSupportsRole,
} from "@rakazo/contracts";
import type { ReviewedCompanyConnection } from "@rakazo/db";
import {
  createGroupRepos,
  createRepos,
  IsolationError,
  recordSecurityEvent,
  runAsTenant,
  withKoalaAccessSubject,
  withOriginalOrganizationSharing,
} from "@rakazo/db";
import { procedureSecurityEvent } from "../auth/security-audit.js";
import { createAgentImportServices } from "../bots/agent-import-services.js";
import { createAgentSkillsService } from "../bots/agent-skills.js";
import { createBotRemoval } from "../bots/bot-removal.js";
import { rosterChangeFor } from "../bots/roster-procedures.js";
import { createTaughtSkillsService } from "../bots/taught-skills.js";
import { guardConsultantRpc } from "../consultant-access.js";
import { createMcpServers } from "../integrations/mcp-servers.js";
import { koalaAccessRpcGuard } from "../koala-access-guard.js";
import { createModelConnector } from "../models/model-credentials.js";
import type { RouterDeps } from "../router.js";
import { createRoutineAnnouncer } from "../routines/routines.js";
import { spaceChangesFor } from "../spaces/space-change-procedures.js";
import { ModelCreditOfferingUnavailableError } from "./model-role-errors.js";
import { meDto } from "./shared.js";

/**
 * Runs an authenticated procedure with row-level security scoped to the actor's
 * Space. A streamed result is read after the procedure returns, so each step of
 * its iterator re-enters the same scope.
 */
export async function asTenant<T extends { output: unknown }>(
  actor: Actor,
  next: () => T | PromiseLike<T>,
): Promise<T> {
  const result = await withKoalaAccessSubject(actor, () => runAsTenant(actor, next));
  const output = result.output;
  if (!output || typeof output !== "object" || !(Symbol.asyncIterator in output)) return result;
  const iterator = output as AsyncIterator<unknown> & AsyncIterable<unknown>;
  const scoped: AsyncIterableIterator<unknown> = {
    next: (...args) =>
      koalaStreamNotFound(
        withKoalaAccessSubject(actor, () => runAsTenant(actor, () => iterator.next(...args))),
      ),
    return: (value) =>
      withKoalaAccessSubject(actor, () =>
        runAsTenant(actor, () => iterator.return?.(value) ?? { done: true as const, value }),
      ),
    throw: (error) =>
      withKoalaAccessSubject(actor, () =>
        runAsTenant(actor, () => (iterator.throw ? iterator.throw(error) : Promise.reject(error))),
      ),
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
    browserSessionCookie?: string;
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
  const onboardingDeps = {
    prisma: deps.prisma,
    events: deps.events,
    connectors: deps.connectors,
    jobs: deps.jobs,
  };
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
  const { verifyModelConnection } = createModelConnector(deps, codexCatalog);
  const favicons = deps.favicons ?? createFaviconResolver();
  const refreshExpiredCredential =
    deps.refreshExpiredModelCredential ??
    ((scope: { userId: string; spaceId: string }, secretId: string, provider: string) =>
      kickModelCredentialRefresh(deps.prisma, deps.secrets, scope, secretId, provider));
  const botModelValidation = (actor: Actor) => ({
    prisma: deps.prisma,
    secretStore: deps.secrets,
    codexCatalog,
    providerCatalog: deps.providerCatalog,
    allowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint === true,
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
    verifyModelConnection,
    prepareMcpServer,
    insertMcpServer,
    announceRoutine,
  });
  // A settings view omits unverified accounts when the store is down. Saves that add a
  // choice still require a live catalog and propagate the failure before writing.
  const roleViewOptions = (actor: Actor, role: ModelRole) =>
    modelRoleOptions(actor, role).catch((error: unknown) => {
      if (error instanceof SecretStoreUnavailableError) return [];
      throw error;
    });
  const deploymentDefault = async (
    actor: Actor,
    role: ModelRole,
  ): Promise<Pick<ModelRoleView, "deploymentPrimary">> => {
    if (role === "approval") {
      const checker = deploymentModelRole(role, {
        includedApproval: deps.billing?.modelCreditsEnabled,
      }).primary;
      if (!checker) return { deploymentPrimary: null };
      const catalog = await roleViewOptions(actor, role);
      const matches = catalog.filter(
        (item) =>
          item.provider === canonicalPiProviderId(checker.provider) && item.id === checker.modelId,
      );
      const connection = matches.length === 1 ? matches[0]?.credentialIds?.[0] : undefined;
      return { deploymentPrimary: connection ? { ...checker, credentialId: connection } : null };
    }
    if (role !== "main") return { deploymentPrimary: null };
    const selected = await memberOrganizationMainModel(deps.prisma, actor);
    if (!selected?.organizationConnectionId) return { deploymentPrimary: null };
    const id = ORGANIZATION_MODEL_CONNECTION_PREFIX + selected.organizationConnectionId;
    const available = await roleViewOptions(actor, role);
    const matches = available.some(
      (item) =>
        item.provider === selected.provider &&
        item.id === selected.modelId &&
        item.credentialIds?.includes(id),
    );
    return {
      deploymentPrimary: matches
        ? { provider: selected.provider, modelId: selected.modelId, credentialId: id }
        : null,
    };
  };
  const withImageInput = async (
    actor: Actor,
    role: ModelRole,
    view: ModelRoleView,
  ): Promise<ModelRoleView> => {
    if (!view.primary && !view.deploymentPrimary && !view.backups.length) return view;
    const entries = await roleViewOptions(actor, role);
    const entryFor = (choice: NonNullable<ModelRoleView["primary"]>) => {
      const matches = entries.filter(
        (item) =>
          item.provider === canonicalPiProviderId(choice.provider) &&
          item.id === choice.modelId &&
          (!choice.credentialId || item.credentialIds?.includes(choice.credentialId)),
      );
      return matches.length === 1 ? matches[0] : undefined;
    };
    // An account preference can refer to a model paid for by a different company.
    const primary = view.primary && entryFor(view.primary) ? view.primary : null;
    const backups = view.backups.filter((choice) => Boolean(entryFor(choice)));
    const main = role === "main" && (primary ?? view.deploymentPrimary);
    return {
      ...view,
      primary,
      backups,
      ...(main ? { seesImages: entryFor(main)?.images === true } : {}),
    };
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
  const modelRoleOptions = async (
    actor: Actor,
    role?: ModelRole,
    validation?: Parameters<typeof loadChatModelConnections>[0]["validation"],
  ): Promise<ModelCatalogEntry[]> => {
    const catalog: ModelCatalogEntry[] =
      role === "approval" ? [...listPiCatalog(), ...decisionModelCatalog()] : listPiCatalog();
    const catalogById = new Map(
      catalog.map((entry) => [JSON.stringify([entry.provider, entry.id]), entry]),
    );
    const { states } = await loadChatModelConnections(
      {
        prisma: deps.prisma,
        secretStore: catalogSecretReader(),
        validation,
        catalog,
        settings: {
          allowPrivateEndpoint: deps.env.mcpAllowPrivateEndpoint === true,
          codex: codexCatalog,
          provider: deps.providerCatalog ?? providerCatalogCache,
        },
      },
      actor,
    );
    const entries: ModelCatalogEntry[] = [];
    for (const state of states.values()) {
      for (const option of state.models) {
        const key = JSON.stringify([option.provider, option.modelId]);
        const original = state.catalogEntries?.get(option.modelId) ?? catalogById.get(key);
        const entry: ModelCatalogEntry = {
          ...original,
          provider: option.provider,
          id: option.modelId,
          label: option.name,
          billing: "Azienda",
          thinkingLevels: state.modelsAllowingThinkingOff?.has(option.modelId)
            ? ["off", ...option.thinkingLevels]
            : option.thinkingLevels,
          credentialIds: [state.credential.id],
          images: original?.images ?? state.imageModels?.has(option.modelId) ?? false,
        };
        if (!role || modelSupportsRole(entry, role)) entries.push(entry);
      }
    }
    return entries;
  };
  const modelRoleCatalog = async (
    actor: Actor,
    role?: ModelRole,
    validation?: Parameters<typeof loadChatModelConnections>[0]["validation"],
  ): Promise<ModelCatalogEntry[]> => {
    const models = new Map<string, ModelCatalogEntry>();
    for (const option of await modelRoleOptions(actor, role, validation)) {
      const key = JSON.stringify([option.provider, option.id]);
      const existing = models.get(key);
      if (existing) {
        existing.credentialIds!.push(...option.credentialIds!);
        existing.images ||= option.images;
      } else models.set(key, option);
    }
    return [...models.values()];
  };
  /** The connection serving each choice (null when deployment-managed), the one runs use. */
  const validateRoleChoices = async (
    actor: Actor,
    role: ModelRole,
    patch: Partial<ModelRoleSettings>,
  ) => {
    const reviewed: (ReviewedCompanyConnection & { modelId: string })[] = [];
    const choices = [...(patch.primary ? [patch.primary] : []), ...(patch.backups ?? [])];
    // An old funded choice can be displayed or removed, but cannot be selected for a new save.
    if (choices.some((choice) => choice.creditOfferingId))
      throw new ModelCreditOfferingUnavailableError();
    if (!choices.length) return { patch, reviewed };
    for (const choice of choices) assertUpstreamModelProviderAllowed(choice.provider);
    const sources = new Map<string, ReviewedCompanyConnection>();
    const catalog = await modelRoleOptions(actor, role, { choices, sources });
    const bind = (choice: NonNullable<ModelRoleSettings["primary"]>) => {
      const matches = catalog.filter(
        (item) =>
          item.provider === canonicalPiProviderId(choice.provider) &&
          item.id === choice.modelId &&
          (!choice.credentialId || item.credentialIds?.includes(choice.credentialId)),
      );
      const entry = matches.length === 1 ? matches[0] : undefined;
      if (!entry)
        throw new ORPCError("BAD_REQUEST", {
          message: "Scegli un collegamento aziendale disponibile per questo modello.",
        });
      if (choice.thinkingLevel && !entry.thinkingLevels?.includes(choice.thinkingLevel))
        throw new ORPCError("BAD_REQUEST", {
          message: "Scegli un livello di impegno disponibile per questo modello.",
        });
      const credentialId = choice.credentialId ?? entry.credentialIds![0]!;
      const connection = sources.get(credentialId);
      if (!connection)
        throw new ORPCError("CONFLICT", { message: "Il collegamento è cambiato. Riprova." });
      reviewed.push({ ...connection, modelId: choice.modelId });
      return { ...choice, credentialId };
    };
    return {
      patch: {
        ...patch,
        ...(patch.primary ? { primary: bind(patch.primary) } : {}),
        ...(patch.backups ? { backups: patch.backups.map(bind) } : {}),
      },
      reviewed,
    };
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
    return withOriginalOrganizationSharing(
      deps.organizationSharingReady ?? KOALA_ORGANIZATION_SHARING_READY,
      () => asTenant(actor, () => next({ context: { ...context, actor } })),
    );
  });

  const authed = os.use(signedIn).use(async ({ context, next, path }, input) => {
    await koalaAccessRpcGuard(deps.prisma, context.actor, path, input);
    if (!(deps.organizationSharingReady ?? KOALA_ORGANIZATION_SHARING_READY)) {
      const route = path.join("/");
      const shared =
        route.startsWith("organizations/vault/") ||
        [
          "connections/beginForOrganization",
          "connections/reconnectOrganization",
          "mcp/servers/createForOrganization",
        ].includes(route) ||
        (["capabilities/add", "capabilities/install", "agentSkills/create"].includes(route) &&
          input &&
          typeof input === "object" &&
          "organization" in input &&
          input.organization === true);
      if (shared)
        throw new ORPCError("FORBIDDEN", {
          message:
            "La condivisione aziendale sarà disponibile dopo l’attivazione dei livelli di accesso.",
        });
    }
    const result = await next();
    const event = procedureSecurityEvent(path, input, context.actor, result.output);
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
    favicons,
    refreshExpiredCredential,
    botModelValidation,
    removeBot,
    agentImportServices,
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
