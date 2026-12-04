import { createHash } from "node:crypto";
import {
  aiRecipient,
  cloudAgentForActor,
  cloudAgentsEnabled,
  cloudAgentsForActor,
  companyModelForChoice,
  companyVoiceChoices,
  externalMemoryProvidersEnabled,
  KoalaModelDeniedError,
  koalaCredentialTarget,
  koalaGateway,
  loadChatModelConnections,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  parseModelSecret,
  resolveMemberMainModel,
  selectConfiguredModel,
  selectedOrganizationModelConnection,
} from "@rakazo/adapters";
import type {
  Actor,
  AiConsentQuery,
  AiConsentStatus,
  AiRecipient,
  ModelRoleChoice,
  SettingsScope,
} from "@rakazo/contracts";
import { AI_DISCLOSURE_VERSION, AI_PRIVACY_URL } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import {
  findDefaultVoiceCredential,
  listModelRoleChoices,
  listVoicePreferences,
  modelRoleTarget,
  voicePreferenceTarget,
} from "@rakazo/db";
import { includedVoice, voiceCredentialServer } from "../calls/voice.js";
import { getPageRevisionRecipient } from "../content/page-revisions.js";
import type { RouterDeps } from "../router.js";
import { resolveThreadTarget } from "../threads/thread-target.js";
import { deploymentVoiceRecipients } from "../voice/deployment-consent.js";

export async function pageRevisionConsent(deps: RouterDeps, actor: Actor, pageId: string) {
  const { key, recipient } = await getPageRevisionRecipient(deps, actor, pageId);
  const allowed =
    recipient &&
    (await deps.prisma.aiDataConsent.findFirst({
      where: {
        userId: actor.userId,
        spaceId: actor.spaceId,
        recipientKey: recipient.key,
        version: AI_DISCLOSURE_VERSION,
      },
      select: { recipientKey: true },
    }));
  return {
    key,
    status: {
      scope: consentScope(actor, pageId),
      version: AI_DISCLOSURE_VERSION,
      privacyUrl: deps.env.privacyPolicyUrl || AI_PRIVACY_URL || undefined,
      recipients: recipient ? [{ ...recipient, allowed: Boolean(allowed) }] : [],
    } satisfies AiConsentStatus,
  };
}

export async function aiConsentStatus(
  deps: RouterDeps,
  actor: Actor,
  query: AiConsentQuery = {},
): Promise<AiConsentStatus> {
  if (query.pageId) return (await pageRevisionConsent(deps, actor, query.pageId)).status;
  const uses = query.uses ?? ["model", "memory", "voice"];
  const transcribeOnly = query.voiceOperation === "transcribe";
  const synthesizeOnly = query.voiceOperation === "synthesize";
  const modelsEnabled = uses.includes("model") && deps.env.agentRuntime !== "scripted";
  const target =
    query.botId || query.groupId ? await resolveThreadTarget(deps.prisma, actor, query) : null;
  const botIds = target
    ? target.kind === "bot"
      ? [target.botId]
      : target.memberBotIds
    : undefined;
  const [
    companyModels,
    roleChoices,
    main,
    bots,
    routines,
    voices,
    memory,
    settings,
    consents,
    declines,
  ] = await Promise.all([
    modelsEnabled
      ? loadChatModelConnections({ prisma: deps.prisma, secretStore: deps.secrets }, actor)
      : null,
    modelsEnabled
      ? modelRoleTarget(deps.prisma, actor).then((roles) =>
          listModelRoleChoices(deps.prisma, roles),
        )
      : [],
    modelsEnabled
      ? resolveMemberMainModel({ prisma: deps.prisma, secretStore: deps.secrets }, actor)
      : null,
    modelsEnabled
      ? // Consult the company models assigned to bots this request can reach.
        deps.prisma.bot.findMany({
          where: {
            spaceId: actor.spaceId,
            archivedAt: null,
            ...(botIds ? { id: { in: botIds } } : {}),
          },
          select: { modelProvider: true, modelId: true, thinkingLevel: true },
        })
      : [],
    // An active routine with its own model is another recipient for this bot.
    // A paused routine is included only when this check is for that routine,
    // so it does not block an ordinary chat message.
    modelsEnabled
      ? deps.prisma.routine.findMany({
          where: {
            userId: actor.userId,
            spaceId: actor.spaceId,
            modelProvider: { not: null },
            modelId: { not: null },
            bot: { archivedAt: null },
            ...(botIds ? { botId: { in: botIds } } : {}),
            OR: query.routineId ? [{ active: true }, { id: query.routineId }] : [{ active: true }],
          },
          select: { modelProvider: true, modelId: true, thinkingLevel: true },
        })
      : [],
    uses.includes("voice")
      ? query.uses
        ? findDefaultVoiceCredential(deps.prisma, actor, query.settingsScope).then((credential) =>
            credential ? [{ credential, isDefault: true }] : [],
          )
        : voicePreferenceTarget(deps.prisma, actor, query.settingsScope).then((target) =>
            listVoicePreferences(deps.prisma, target),
          )
      : [],
    uses.includes("memory") && externalMemoryProvidersEnabled()
      ? deps.prisma.spaceMemoryConfig.findUnique({ where: { spaceId: actor.spaceId } })
      : null,
    modelsEnabled ? deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } }) : null,
    deps.prisma.aiDataConsent.findMany({
      where: { userId: actor.userId, spaceId: actor.spaceId, version: AI_DISCLOSURE_VERSION },
    }),
    deps.prisma.aiDataDecline.findMany({
      where: { userId: actor.userId, spaceId: actor.spaceId, version: AI_DISCLOSURE_VERSION },
    }),
  ]);
  const allowed = new Set(consents.map((row) => row.recipientKey));
  const declined = new Set(declines.map((row) => row.recipientKey));
  const recipients = new Map<string, AiRecipient>();
  const add = (recipient: ReturnType<typeof aiRecipient>, optional = false) => {
    if (!recipient) return;
    // A recipient the request needs anywhere is needed, whatever else can also use it.
    const existing = recipients.get(recipient.key);
    const required = !optional || (existing !== undefined && !existing.optional);
    recipients.set(recipient.key, {
      ...recipient,
      allowed: allowed.has(recipient.key),
      ...(required ? {} : { optional: true, declined: declined.has(recipient.key) }),
    });
  };
  if (modelsEnabled) {
    const deployment = deps.env.deploymentModelConfigured
      ? { provider: deps.env.defaultProvider, model: deps.env.defaultModel }
      : null;
    type SelectedModel = ReturnType<typeof selectConfiguredModel>;
    const selected: Array<
      Pick<SelectedModel, "provider" | "id" | "credential" | "thinkingLevel"> & {
        connectionId?: string;
        optional?: boolean;
      }
    > = await Promise.all(
      (target ? [...bots, ...routines] : [null, ...bots, ...routines]).map(async (override) => {
        const company =
          override?.modelProvider && override.modelId
            ? await companyModelForChoice(
                deps.prisma,
                actor,
                override.modelProvider,
                override.modelId,
              )
            : null;
        const selected = selectConfiguredModel({
          override,
          overrideCredential: null,
          main,
          hostedProvider: deps.billing?.modelCreditsEnabled ? deps.env.defaultProvider : undefined,
          defaults: { settings, deployment },
        });
        return { ...selected, connectionId: company ?? selected.connectionId };
      }),
    );
    // Helpers can select any company connection granted to this audience.
    for (const connection of companyModels?.connections ?? []) {
      for (const model of connection.models) {
        selected.push({
          provider: model.provider,
          id: model.modelId,
          credential: null,
          connectionId: connection.id,
          thinkingLevel: null,
          optional: true,
        });
      }
    }
    const otherChoices: Array<ModelRoleChoice & { optional?: boolean }> = roleChoices.map(
      (choice) => ({
        ...choice,
        optional: choice.role === "main" && choice.position > 0,
      }),
    );
    if (deps.env.teamChatJudgeProvider && deps.env.teamChatJudgeModel)
      otherChoices.push({
        provider: deps.env.teamChatJudgeProvider,
        modelId: deps.env.teamChatJudgeModel,
      });
    for (const choice of otherChoices) {
      if (choice.creditOfferingId) continue;
      const id = await companyModelForChoice(
        deps.prisma,
        actor,
        choice.provider,
        choice.modelId,
        choice.credentialId,
      );
      if (id)
        selected.push({
          provider: choice.provider,
          id: choice.modelId,
          connectionId: id,
          credential: null,
          thinkingLevel: null,
          optional: choice.optional,
        });
    }
    const models = new Map<string, (typeof selected)[number]>();
    for (const model of selected) {
      if (!model.provider) continue;
      const key = JSON.stringify([model.provider, model.id, model.connectionId]);
      const existing = models.get(key);
      if (!existing || (existing.optional && !model.optional)) models.set(key, model);
    }
    const gateway = koalaGateway(deps.prisma);
    for (const model of models.values()) {
      let credential: ReturnType<typeof parseModelSecret> | undefined;
      let hasCredential = false;
      if (model.id && model.connectionId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)) {
        const row = await selectedOrganizationModelConnection(
          deps.prisma,
          actor,
          model.connectionId,
          model.provider!,
          model.id,
        );
        if (!row) continue;
        hasCredential = true;
        try {
          credential = parseModelSecret(await deps.secrets.load(row.ciphertext, row.secretId));
        } catch {
          // Unreadable credentials still disclose by provider; the base URL is unknown.
          credential = undefined;
        }
      }
      const target = koalaCredentialTarget(credential, hasCredential);
      try {
        await gateway.check({
          ...actor,
          ...target,
          botId: query.botId,
          provider: model.provider!,
          model: model.id ?? "",
          purpose: "verifica consenso",
        });
      } catch (error) {
        if (error instanceof KoalaModelDeniedError) continue;
        throw error;
      }
      add(
        aiRecipient({
          provider: model.provider!,
          baseUrl: target.endpoint,
          use: "model",
        }),
        model.optional,
      );
    }
  }
  const voiceChoices = voices.some((v) => v.credential.koalaVoiceModel)
    ? await companyVoiceChoices(deps.prisma, actor)
    : [];
  const visibleVoices = voices.filter(
    (v) =>
      v.credential.provider === "macos" ||
      voiceChoices.some(
        (c) => c.provider === v.credential.provider && c.id === v.credential.koalaVoiceModel,
      ),
  );
  if (uses.includes("voice") && !visibleVoices.some((voice) => voice.isDefault)) {
    const included = await includedVoice(deps, actor, query.settingsScope);
    if (included)
      for (const recipient of deploymentVoiceRecipients(included.deployment, {
        synthesize: included.synthesize && !transcribeOnly,
        transcribe: included.transcribe && !synthesizeOnly,
      }))
        add(recipient);
  }
  for (const voice of visibleVoices) {
    // A self-hosted server is disclosed by its own origin, like a custom model endpoint.
    const server = await voiceCredentialServer(deps, actor, voice.credential);
    const baseUrl = transcribeOnly ? server?.sttEndpoint || server?.endpoint : server?.endpoint;
    add(
      aiRecipient({
        provider: voice.credential.provider,
        use: "voice",
        baseUrl,
      }),
    );
    if (!query.voiceOperation && server?.sttEndpoint) {
      add(
        aiRecipient({
          provider: voice.credential.provider,
          use: "voice",
          baseUrl: server.sttEndpoint,
        }),
      );
    }
  }
  if (memory)
    add(
      aiRecipient({
        provider: memory.provider,
        use: "memory",
        baseUrl:
          memory.settings &&
          typeof memory.settings === "object" &&
          !Array.isArray(memory.settings) &&
          typeof memory.settings.baseUrl === "string"
            ? memory.settings.baseUrl
            : undefined,
      }),
    );
  // Each target agent's own connection and the deployment's, which takes over once that one
  // stops answering; without a target, every one any agent may use, so allowing what a
  // targeted check showed always finds it.
  const owner = { spaceId: actor.spaceId, userId: actor.userId };
  const cloudAgents = !uses.includes("model")
    ? []
    : botIds
      ? [
          ...(await Promise.all(
            botIds.map((botId) => cloudAgentForActor(deps, { ...owner, botIds: [botId] })),
          )),
          cloudAgentsEnabled(deps.cloudAgent, actor.spaceId) ? deps.cloudAgent : null,
        ]
      : await cloudAgentsForActor(deps, owner);
  for (const cloudAgent of cloudAgents) {
    if (!cloudAgent || cloudAgent.provider.describe().capabilities.offline) continue;
    add(
      aiRecipient({
        provider: cloudAgent.provider.describe().id,
        use: "model",
        baseUrl: cloudAgent.baseUrl,
      }),
    );
  }
  return {
    scope: consentScope(actor),
    version: AI_DISCLOSURE_VERSION,
    privacyUrl: deps.env.privacyPolicyUrl || AI_PRIVACY_URL || undefined,
    recipients: [...recipients.values()],
  };
}

function consentScope(actor: Actor, pageId?: string) {
  return createHash("sha256")
    .update(JSON.stringify([actor.userId, actor.spaceId, ...(pageId ? [pageId] : [])]))
    .digest("hex");
}

export async function allowAiConsent(
  deps: RouterDeps,
  actor: Actor,
  input: {
    scope: string;
    version: string;
    keys: string[];
    settingsScope?: SettingsScope;
    pageId?: string;
  },
) {
  // Checked against the same settings copy the member reviewed.
  const current = await aiConsentStatus(deps, actor, {
    settingsScope: input.settingsScope,
    pageId: input.pageId,
  });
  const known = new Set(current.recipients.map((recipient) => recipient.key));
  if (
    input.scope !== current.scope ||
    input.version !== current.version ||
    input.keys.some((key) => !known.has(key))
  ) {
    throw new ClientError("CONFLICT", "AI data sharing changed. Review it again.");
  }
  // Interactive rather than a batch: a batch cannot carry the request's database context.
  await deps.prisma.$transaction(async (tx) => {
    await tx.aiDataDecline.deleteMany({
      where: { userId: actor.userId, spaceId: actor.spaceId, recipientKey: { in: input.keys } },
    });
    for (const recipientKey of input.keys)
      await tx.aiDataConsent.upsert({
        where: {
          userId_spaceId_recipientKey: {
            userId: actor.userId,
            spaceId: actor.spaceId,
            recipientKey,
          },
        },
        create: {
          userId: actor.userId,
          spaceId: actor.spaceId,
          recipientKey,
          version: current.version,
        },
        update: { version: current.version, grantedAt: new Date() },
      });
  });
  return {
    ...current,
    recipients: current.recipients.map((recipient) =>
      input.keys.includes(recipient.key) ? { ...recipient, allowed: true } : recipient,
    ),
  };
}

/** "Not now" for recipients only helpers and backup models use, so they skip them here. */
export async function declineAiConsent(
  deps: RouterDeps,
  actor: Actor,
  input: {
    scope: string;
    version: string;
    keys: string[];
    botId?: string;
    groupId?: string;
    routineId?: string;
  },
) {
  const { botId, groupId, routineId } = input;
  const current = await aiConsentStatus(deps, actor, { botId, groupId, routineId });
  const optional = new Set(
    current.recipients.filter((recipient) => recipient.optional).map((recipient) => recipient.key),
  );
  if (
    input.scope !== current.scope ||
    input.version !== current.version ||
    input.keys.some((key) => !optional.has(key))
  ) {
    throw new ClientError("CONFLICT", "AI data sharing changed. Review it again.");
  }
  await deps.prisma.$transaction(async (tx) => {
    for (const recipientKey of input.keys)
      await tx.aiDataDecline.upsert({
        where: {
          userId_spaceId_recipientKey: {
            userId: actor.userId,
            spaceId: actor.spaceId,
            recipientKey,
          },
        },
        create: {
          userId: actor.userId,
          spaceId: actor.spaceId,
          recipientKey,
          version: current.version,
        },
        update: { version: current.version, declinedAt: new Date() },
      });
  });
  return { ok: true as const };
}
