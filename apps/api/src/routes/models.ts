import { ORPCError } from "@orpc/server";
import { isSignInRetryRequest, isTransientModelError } from "@rakazo/adapter-kit";
import type { PiOAuthPersist } from "@rakazo/adapters";
import {
  allowedModelProviderCatalog,
  assertModelProviderAllowed,
  assertUpstreamModelProviderAllowed,
  companyModelForChoice,
  compatibleEndpointPreset,
  decisionModelCatalog,
  defaultCatalogModelId,
  listPiCatalog,
  loadChatModelConnections,
  ModelProviderNotAllowedError,
  ModelSignInError,
  mediaModelsView,
  modelCredentialDto,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  oauthAccountChange,
  oauthCredentialAccountId,
  oauthCredentialEmail,
  offeredCatalog,
  parseModelSecret,
  probeCatalogProviderModels,
  probeOpenAiCompatibleModels,
  providerCatalogCache,
  serializeModelSecret,
  setMediaModel,
  storedOpenAiCompatibleProbeHeaders,
  storedOpenAiCompatibleProbeKey,
  subscriptionSignInChoice,
} from "@rakazo/adapters";
import type { Actor, ModelCredential } from "@rakazo/contracts";
import {
  backupChoiceKey,
  ConnectionSetupError,
  OPENAI_COMPATIBLE_PROVIDER_ID,
  ThinkingLevelSchema,
  usableModelId,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import {
  accountPreferencesChangesScope,
  appliedModelRole,
  deleteUnreferencedCredentialSecret,
  deploymentModelChangesScope,
  getModelRole,
  managedOrganizationId,
  modelCredentialProviderFilter,
  modelRoleTarget,
  Prisma,
  runAsSystem,
  runAsSystemInTransaction,
  updateModelRole,
  withTransactionRetry,
} from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import { markExpectedFailure } from "@rakazo/logging/hono";
import { disconnectedModelChoices, modelDisconnectPreview } from "../bots/model-pins.js";
import { mayUsePrivateEndpoint } from "../integrations/mcp-servers.js";
import { changeCompanyModel, saveOrganizationModel } from "../models/company-models.js";
import {
  getDeploymentModelSettings,
  updateDeploymentModelSettings,
} from "../models/deployment-model-settings.js";
import {
  createModelConnector,
  modelConnectionErrorMessage,
  throwIfAborted,
} from "../models/model-credentials.js";
import type { RouterContext } from "./context.js";
import { organizationModelConnectionRoutes } from "./organization-model-connections.js";

export function assertAllowedConnection(provider: string, type: "oauth" | "api-key") {
  try {
    assertModelProviderAllowed(provider, type);
  } catch (error) {
    throw new ORPCError("BAD_REQUEST", { message: (error as Error).message });
  }
}

/** What a probe found wrong with the server or its details is the member's to fix. */
function probeRefusal(
  error: unknown,
  attempted: { apiKey?: string; headers?: Record<string, string> },
): unknown {
  return error instanceof ConnectionSetupError
    ? new ClientError(
        "BAD_REQUEST",
        modelConnectionErrorMessage(error, "Could not list models", attempted),
      )
    : error;
}

/** Complete the company sign-in only while the person still manages this organization. */
function companySignInSaver(ctx: RouterContext) {
  return (actor: Actor): PiOAuthPersist<ModelCredential> =>
    async (login) => {
      assertAllowedConnection(login.provider, "oauth");
      const id = login.credentialId?.replace(/^organization:/, "");
      const existing = id
        ? await runAsSystem("recheck the organization sign-in before saving", async () => {
            const org = await managedOrganizationId(ctx.deps.prisma, actor);
            return org
              ? ctx.deps.prisma.organizationModelConnection.findFirst({
                  where: { id, organizationId: org, provider: login.provider },
                  select: {
                    id: true,
                    modelId: true,
                    label: true,
                    ciphertext: true,
                    secretId: true,
                  },
                })
              : null;
          })
        : null;
      if (id && !existing)
        throw new ModelSignInError("Il collegamento aziendale da rinnovare non è disponibile.");
      if (existing) {
        const previous = parseModelSecret(
          await ctx.deps.secrets.load(existing.ciphertext, existing.secretId),
        );
        if (previous.kind === "oauth" && previous.reconnectRequired && !previous.previousAccountId)
          throw new ModelSignInError(
            "L’identità del vecchio account non è verificabile. Crea un nuovo collegamento aziendale.",
          );
        if (
          previous.kind !== "oauth" ||
          (previous.reconnectRequired
            ? previous.previousAccountId !== oauthCredentialAccountId(login.credential)
            : oauthAccountChange(previous.credential, login.credential))
        )
          throw new ModelSignInError(
            "Accedi con lo stesso account aziendale per rinnovare il collegamento.",
          );
      }
      const choice = subscriptionSignInChoice(
        login.provider,
        login.modelId ?? existing?.modelId,
        login.thinkingLevel,
      );
      const plaintext = serializeModelSecret({ kind: "oauth", credential: login.credential });
      const modelId =
        usableModelId(choice.modelId) ?? defaultCatalogModelId(login.provider, plaintext);
      if (!modelId) throw new ModelSignInError("Scegli un modello per l’azienda.");
      const saved = await saveOrganizationModel(
        ctx.deps,
        actor,
        {
          provider: login.provider,
          connectionId: existing?.id,
          expectedSecretId: existing?.secretId,
          modelId,
          thinkingLevel: ThinkingLevelSchema.nullish().parse(choice.thinkingLevel),
          defaultForActor:
            login.makeDefault === false ? undefined : login.makeDefault ? "always" : "ifUnset",
          label:
            login.label ??
            existing?.label ??
            oauthCredentialEmail(login.credential) ??
            listPiCatalog().find((item) => item.provider === login.provider)?.providerName ??
            login.provider,
        },
        plaintext,
        login.signal,
      );
      return {
        ...saved,
        id: ORGANIZATION_MODEL_CONNECTION_PREFIX + saved.id,
        hasKey: true,
        authKind: "oauth",
      };
    };
}

export function modelsRoutes(ctx: RouterContext) {
  const {
    deps,
    codexCatalog,
    deploymentDefault,
    withImageInput,
    modelRoleCatalog,
    validateRoleChoices,
    authed,
  } = ctx;
  const saveSignIn = companySignInSaver(ctx);
  return {
    models: {
      organizationConnections: organizationModelConnectionRoutes(ctx),
      list: authed.models.list.handler(async ({ context, input }) =>
        input?.purpose === "setup" &&
        (await runAsSystem("authorize the company model setup catalog", () =>
          managedOrganizationId(deps.prisma, context.actor),
        ))
          ? allowedModelProviderCatalog([
              ...offeredCatalog(listPiCatalog()),
              ...decisionModelCatalog(),
            ])
          : modelRoleCatalog(context.actor),
      ),
      credentials: authed.models.credentials.handler(async ({ context: { actor } }) => {
        const canManage = Boolean(
          await runAsSystem("read model settings for company administrators", () =>
            managedOrganizationId(deps.prisma, actor),
          ),
        );
        const { states } = await loadChatModelConnections(
          { prisma: deps.prisma, secretStore: deps.secrets, withCredentialSummary: canManage },
          actor,
        );
        const selected = await appliedModelRole(deps.prisma, actor, "main");
        const selectedId = selected.primary?.credentialId;
        return [...states.values()].map(
          ({ credential, models, authKind, modelSettings, supportsImages, summary }) => {
            const main =
              credential.id === selectedId
                ? models.find((option) => option.modelId === selected.primary?.modelId)
                : undefined;
            return {
              id: credential.id,
              provider: credential.provider,
              label: credential.label,
              hasKey: true,
              ...summary,
              ...(main && summary?.enabledModelIds?.includes(main.modelId)
                ? {
                    enabledModelIds: [
                      main.modelId,
                      ...summary.enabledModelIds.filter((id) => id !== main.modelId),
                    ],
                  }
                : {}),
              modelId: main?.modelId ?? credential.defaultModel ?? undefined,
              isDefault: Boolean(main),
              authKind:
                authKind === "oauth"
                  ? ("oauth" as const)
                  : authKind === "openai_compatible"
                    ? ("openai_compatible" as const)
                    : ("api_key" as const),
              modelSettings,
              supportsImages,
            };
          },
        );
      }),
      forRole: authed.models.forRole.handler(async ({ context, input }) =>
        modelRoleCatalog(context.actor, input.role),
      ),
      role: authed.models.role.handler(async ({ context, input }) => {
        if (input.expectedUserId && input.expectedUserId !== context.actor.userId)
          throw new ORPCError("FORBIDDEN");
        const { actor } = context;
        const { role, scope } = input;
        const [settings, deployment] = await Promise.all([
          modelRoleTarget(deps.prisma, actor, scope).then((target) =>
            getModelRole(deps.prisma, target, role),
          ),
          deploymentDefault(actor, role),
        ]);
        return withImageInput(actor, role, { ...settings, ...deployment });
      }),
      setRole: authed.models.setRole.handler(async ({ context, input }) => {
        if (input.expectedUserId && input.expectedUserId !== context.actor.userId)
          throw new ORPCError("FORBIDDEN");
        const { role, primary, backups, scope } = input;
        const choices = await validateRoleChoices(context.actor, role, { primary, backups });
        const deployment = await deploymentDefault(context.actor, role);
        const settings = await updateModelRole(
          deps.prisma,
          {
            userId: context.actor.userId,
            spaceId: context.actor.spaceId,
            scope,
            requireActiveOverride: input.requireActiveOverride,
          },
          role,
          choices.patch,
          choices.reviewed,
        );
        return withImageInput(context.actor, role, { ...settings, ...deployment });
      }),
      media: authed.models.media.handler(async ({ context, input }) => {
        if (input.expectedUserId && input.expectedUserId !== context.actor.userId)
          throw new ORPCError("FORBIDDEN");
        const target = await modelRoleTarget(deps.prisma, context.actor, input.scope);
        return mediaModelsView(deps.prisma, target);
      }),
      setMedia: authed.models.setMedia.handler(async ({ context, input }) => {
        if (input.expectedUserId && input.expectedUserId !== context.actor.userId)
          throw new ORPCError("FORBIDDEN");
        const { actor } = context;
        const { role, credentialId, modelId, scope } = input;
        await setMediaModel(
          deps.prisma,
          {
            userId: actor.userId,
            spaceId: actor.spaceId,
            scope,
            requireActiveOverride: input.requireActiveOverride,
          },
          role,
          { credentialId, modelId },
        );
        return mediaModelsView(deps.prisma, await modelRoleTarget(deps.prisma, actor, scope));
      }),
      backups: authed.models.backups.handler(async ({ context }) =>
        (
          await withImageInput(
            context.actor,
            "main",
            await appliedModelRole(deps.prisma, context.actor, "main"),
          )
        ).backups.map(({ provider, modelId, credentialId, creditOfferingId }) => ({
          provider,
          modelId,
          ...(credentialId ? { credentialId } : {}),
          ...(creditOfferingId ? { creditOfferingId } : {}),
        })),
      ),
      setBackups: authed.models.setBackups.handler(async ({ context, input }) => {
        const previous = (await appliedModelRole(deps.prisma, context.actor, "main")).backups;
        const backups = input.map((choice) => {
          if (choice.credentialId || choice.creditOfferingId) return choice;
          const matches = previous.filter(
            (saved) => backupChoiceKey(saved) === backupChoiceKey(choice),
          );
          if (matches.length > 1)
            throw new ClientError("CONFLICT", "Choose one funding connection");
          const saved = matches[0];
          return {
            ...choice,
            ...(saved?.credentialId ? { credentialId: saved.credentialId } : {}),
            ...(saved?.creditOfferingId ? { creditOfferingId: saved.creditOfferingId } : {}),
          };
        });
        const choices = await validateRoleChoices(context.actor, "main", { backups });
        await updateModelRole(
          deps.prisma,
          { userId: context.actor.userId, spaceId: context.actor.spaceId },
          "main",
          choices.patch,
          choices.reviewed,
        );
        await deps.events?.publishSpaceChange?.(
          accountPreferencesChangesScope(context.actor.userId),
          "preferences",
        );
        return { ok: true as const };
      }),
      connect: authed.models.connect.handler(async ({ context, input }) => {
        assertAllowedConnection(input.provider, "api-key");
        const org = await runAsSystem("authorize company model setup", () =>
          managedOrganizationId(deps.prisma, context.actor),
        );
        if (!org)
          throw new ClientError(
            "FORBIDDEN",
            "I modelli li collega il titolare o un amministratore dell’azienda.",
          );
        const named = input.credentialId?.replace(/^organization:/, "");
        const existing =
          input.credentialId === null
            ? null
            : await runAsSystem(
                "authorize the company connection before contacting its provider",
                () =>
                  deps.prisma.organizationModelConnection.findFirst({
                    where: {
                      organizationId: org,
                      provider: input.provider,
                      ...(named ? { id: named } : {}),
                    },
                    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                    select: {
                      id: true,
                      modelId: true,
                      label: true,
                      secretId: true,
                      ciphertext: true,
                    },
                  }),
              );
        if (named && !existing)
          throw new ClientError("NOT_FOUND", "Il collegamento aziendale non è disponibile.");
        const { plaintext } = await createModelConnector(deps, codexCatalog).verifyModelConnection(
          context.actor,
          { ...input, credentialId: null },
          context.signal,
          existing ?? undefined,
        );
        const modelId =
          usableModelId(input.modelId) ??
          existing?.modelId ??
          defaultCatalogModelId(input.provider, plaintext);
        if (!modelId) throw new ClientError("BAD_REQUEST", "Scegli un modello per l’azienda.");
        const saved = await saveOrganizationModel(
          deps,
          context.actor,
          {
            ...input,
            modelId,
            label: input.label ?? existing?.label ?? input.provider,
            connectionId: existing?.id,
            expectedSecretId: existing?.secretId,
            defaultForActor:
              input.makeDefault === false ? undefined : input.makeDefault ? "always" : "ifUnset",
          },
          plaintext,
          context.signal,
        );
        return modelCredentialDto(
          {
            ...saved,
            defaultModel: modelId,
            supportsImages: input.supportsImages,
            id: ORGANIZATION_MODEL_CONNECTION_PREFIX + saved.id,
          },
          plaintext,
        );
      }),
      probeOpenAiCompatible: authed.models.probeOpenAiCompatible.handler(
        async ({ context, input }) => {
          assertAllowedConnection(OPENAI_COMPATIBLE_PROVIDER_ID, "api-key");
          const org = await runAsSystem("authorize the company model catalog probe", () =>
            managedOrganizationId(deps.prisma, context.actor),
          );
          if (!org)
            throw new ClientError(
              "FORBIDDEN",
              "I collegamenti ai modelli sono gestiti dall’azienda.",
            );
          const preset = compatibleEndpointPreset(input.baseUrl);
          let apiKey = input.apiKey;
          let headers = input.headers;
          if (!preset?.publicModels && (!apiKey?.trim() || headers === undefined)) {
            const id = input.credentialId?.replace(/^organization:/, "");
            const rows = await runAsSystem(
              "read compatible endpoints of the administrator's company",
              () =>
                deps.prisma.organizationModelConnection.findMany({
                  where: {
                    organizationId: org,
                    provider: OPENAI_COMPATIBLE_PROVIDER_ID,
                    ...(id ? { id } : {}),
                  },
                  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                  select: { id: true, secretId: true, ciphertext: true },
                }),
            );
            const member =
              id || rows.length < 2
                ? null
                : await deps.prisma.spaceMember.findUnique({
                    where: {
                      spaceId_userId: {
                        spaceId: context.actor.spaceId,
                        userId: context.actor.userId,
                      },
                    },
                    select: { organizationModelConnectionId: true },
                  });
            const preferred = member?.organizationModelConnectionId;
            if (preferred)
              rows.sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred));
            for (const row of rows) {
              try {
                const plaintext = await deps.secrets.load(row.ciphertext, row.secretId);
                const savedKey = storedOpenAiCompatibleProbeKey(input.baseUrl, plaintext);
                const savedHeaders = storedOpenAiCompatibleProbeHeaders(input.baseUrl, plaintext);
                if (!savedKey && savedHeaders === undefined) continue;
                if (!apiKey?.trim()) apiKey = savedKey;
                headers ??= savedHeaders;
                break;
              } catch {
                // A broken company credential need not prevent checking this endpoint without it.
              }
            }
          }
          try {
            const models = await probeOpenAiCompatibleModels(
              { ...input, apiKey, headers },
              preset ? deps.modelConnectionFetch : undefined,
              context.signal,
              { allowPrivate: mayUsePrivateEndpoint(deps), catalogProbe: preset !== undefined },
            );
            return { models };
          } catch (error) {
            throw probeRefusal(error, { apiKey, headers });
          }
        },
      ),
      probeCatalog: authed.models.probeCatalog.handler(async ({ context, input }) => {
        assertAllowedConnection(input.provider, "api-key");
        if (
          !(await runAsSystem("authorize the company provider catalog probe", () =>
            managedOrganizationId(deps.prisma, context.actor),
          ))
        )
          throw new ClientError(
            "FORBIDDEN",
            "I collegamenti ai modelli sono gestiti dall’azienda.",
          );
        try {
          const models = await probeCatalogProviderModels(
            { provider: input.provider, apiKey: input.apiKey },
            deps.modelConnectionFetch,
            context.signal,
          );
          return { models };
        } catch (error) {
          throw probeRefusal(error, input);
        }
      }),
      beginOAuth: authed.models.beginOAuth.handler(async ({ context, input }) => {
        assertAllowedConnection(input.provider, "oauth");
        const org = await runAsSystem("authorize company subscription setup", () =>
          managedOrganizationId(deps.prisma, context.actor),
        );
        if (!org)
          throw new ClientError(
            "FORBIDDEN",
            "I modelli li collega il titolare o un amministratore dell’azienda.",
          );
        const id = input.credentialId?.replace(/^organization:/, "");
        if (
          id &&
          !(await runAsSystem("authorize the company subscription to renew", () =>
            deps.prisma.organizationModelConnection.findFirst({
              where: { id, provider: input.provider, organizationId: org },
              select: { id: true },
            }),
          ))
        )
          throw new ClientError(
            "NOT_FOUND",
            "Il collegamento aziendale da rinnovare non è disponibile.",
          );
        return deps.oauthLogins
          .begin({
            userId: context.actor.userId,
            spaceId: context.actor.spaceId,
            provider: input.provider,
            credentialId: id ?? null,
            modelId: input.modelId,
            thinkingLevel: input.thinkingLevel,
            makeDefault: input.makeDefault,
            settingsScope: input.scope,
            label: input.label,
            codePage: input.codePage,
            signal: context.signal,
            persist: saveSignIn(context.actor),
          })
          .catch((error: unknown) => {
            // The provider's sign-in service is down or overloaded; the user tries again later.
            if (isTransientModelError(error) || isSignInRetryRequest(error)) {
              getLogger().warn("rpc models/beginOAuth provider unavailable", {
                reason: error instanceof Error ? error.message : String(error),
              });
              markExpectedFailure();
              throw new ClientError("SERVICE_UNAVAILABLE", "Service Unavailable", undefined, {
                cause: error,
              });
            }
            throw error;
          });
      }),
      submitOAuthCode: authed.models.submitOAuthCode.handler(async ({ context, input }) => {
        return deps.oauthLogins
          .submit(input.loginId, context.actor, input.code, saveSignIn(context.actor))
          .catch((error: unknown) => {
            if (error instanceof ModelSignInError || error instanceof ModelProviderNotAllowedError)
              throw new ORPCError("BAD_REQUEST", { message: error.message, cause: error });
            throw error;
          });
      }),
      completeOAuth: authed.models.completeOAuth.handler(async ({ context, input }) => {
        const result = await deps.oauthLogins
          .complete(input.loginId, context.actor)
          .catch((error: unknown) => {
            if (error instanceof ModelProviderNotAllowedError)
              throw new ORPCError("BAD_REQUEST", { message: error.message, cause: error });
            throw error;
          });
        if (result.status === "error") {
          return { status: "error" as const, error: result.error };
        }
        return result.status === "connected" ? { status: "ready" as const } : result;
      }),
      finishOAuth: authed.models.finishOAuth.handler(async ({ context, input }) => {
        throwIfAborted(context.signal);
        const result = await deps.oauthLogins
          .finish(input.loginId, context.actor)
          .catch((error: unknown) => {
            if (error instanceof ModelProviderNotAllowedError)
              throw new ORPCError("BAD_REQUEST", { message: error.message, cause: error });
            throw error;
          });
        if (result.status === "pending") {
          throw new ORPCError("CONFLICT", { message: "Sign-in has not finished yet." });
        }
        if (result.status === "error") {
          throw new ORPCError("NOT_FOUND", { message: result.error });
        }
        assertAllowedConnection(result.provider, "oauth");
        // The save already counted the connection.
        return result.value;
      }),
      cancelOAuth: authed.models.cancelOAuth.handler(async ({ context, input }) => {
        await deps.oauthLogins.cancel(input.loginId, context.actor, input.reason);
        return { ok: true as const };
      }),
      setDefault: authed.models.setDefault.handler(async ({ context, input }) => {
        assertUpstreamModelProviderAllowed(input.provider);
        const modelId = usableModelId(input.modelId);
        if (!modelId) throw new ClientError("BAD_REQUEST", "Scegli un modello aziendale.");
        const id = await companyModelForChoice(deps.prisma, context.actor, input.provider, modelId);
        if (!id)
          throw new ClientError("BAD_REQUEST", "Scegli un collegamento aziendale disponibile.");
        let thinkingLevel = input.thinkingLevel;
        if (thinkingLevel === undefined) {
          const saved = await appliedModelRole(deps.prisma, context.actor, "main");
          thinkingLevel = [saved.primary, ...saved.backups].find(
            (item) =>
              item?.provider === input.provider &&
              item.modelId === modelId &&
              item.credentialId === id,
          )?.thinkingLevel;
        }
        const primary = {
          provider: input.provider,
          modelId,
          credentialId: id,
          thinkingLevel,
        };
        const choices = await validateRoleChoices(context.actor, "main", { primary });
        await updateModelRole(deps.prisma, context.actor, "main", choices.patch, choices.reviewed);
        return { ok: true as const };
      }),
      saveModelSettings: authed.models.saveModelSettings.handler(async ({ context, input }) => {
        await changeCompanyModel(deps, context.actor, input.credentialId, { settings: input });
        return { ok: true as const };
      }),
      rename: authed.models.rename.handler(async ({ context, input }) => {
        await changeCompanyModel(deps, context.actor, input.credentialId, { label: input.label });
        return { ok: true as const };
      }),
      disconnectPreview: authed.models.disconnectPreview.handler(async ({ context, input }) =>
        modelDisconnectPreview(deps, context.actor, input),
      ),
      disconnect: authed.models.disconnect.handler(async ({ context, input }) => {
        if (input.credentialId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)) {
          await changeCompanyModel(deps, context.actor, input.credentialId, { remove: true });
          return { ok: true as const };
        }
        // Retire pending sign-ins in every space first — the credentials are
        // account-wide, so a finishing OAuth session anywhere could otherwise
        // re-persist a credential the delete below just removed. Removing one
        // connection leaves sign-ins that add another account running.
        await deps.oauthLogins.cancelProvider({
          userId: context.actor.userId,
          provider: input.provider,
          credentialId: input.credentialId,
        });
        const removed = await withTransactionRetry(() =>
          deps.prisma.$transaction(
            async (tx) => {
              const provider = modelCredentialProviderFilter(input.provider);
              const connections = await tx.userModelCredential.findMany({
                where: { userId: context.actor.userId, provider },
              });
              // Older apps disconnect every connection of the provider.
              const existing = input.credentialId
                ? connections.filter((row) => row.id === input.credentialId)
                : connections;
              if (input.credentialId && existing.length === 0) return [];
              const ids = existing.map((row) => row.id);
              const lastConnection = existing.length === connections.length;
              const roleRows = disconnectedModelChoices(
                context.actor.userId,
                provider,
                ids,
                lastConnection,
              );
              // Its models leave every purpose in the account's models and every Space's,
              // like the connection itself; the tenant scope would otherwise limit the
              // Space deletes to the active Space.
              await tx.userModelRoleChoice.deleteMany({ where: roleRows });
              await runAsSystemInTransaction(
                tx,
                "disconnect a model connection from every Space",
                async () => {
                  await tx.spaceModelRoleChoice.deleteMany({ where: roleRows });
                },
              );
              if (existing.length === 0) return [];
              // Credentials are account-wide, so disconnecting removes them from every Space.
              await tx.userModelCredential.deleteMany({
                where: { userId: context.actor.userId, id: { in: ids } },
              });
              for (const row of existing) {
                await deleteUnreferencedCredentialSecret(tx, {
                  credentialKind: "model",
                  credentialId: row.id,
                  secretId: row.secretId,
                });
              }
              return existing.map((row) => row.secretId);
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          ),
        );
        for (const secretId of removed)
          (deps.providerCatalog ?? providerCatalogCache).invalidate(input.provider, secretId);
        return { ok: true as const };
      }),
      deployment: {
        get: authed.models.deployment.get.handler(({ context }) =>
          getDeploymentModelSettings(deps, context.actor),
        ),
        update: authed.models.deployment.update.handler(async ({ context, input }) => {
          const saved = await updateDeploymentModelSettings(
            deps,
            context.actor,
            input,
            context.signal,
          );
          void deps.events?.publishSpaceChange?.(deploymentModelChangesScope, "deploymentModel");
          return saved;
        }),
      },
    },
  };
}
