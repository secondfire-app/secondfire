import type { SecretStore } from "@secondfire/adapter-kit";
import type { PilotReceiver, SecondfireChatPilot, SecondfirePilot } from "@secondfire/contracts";
import {
  creditOfferingFromConnectionId,
  modelRoleConnectionId,
  providerDisplayName,
} from "@secondfire/contracts";
import { PILOT_HELD_RUN_ERROR } from "@secondfire/core";
import type { FoundReceiver, PrismaClient } from "@secondfire/db";
import {
  appliedModelRole,
  chatPilotBots,
  findModelCredentialById,
  freefallAccess,
  holdPilotRun,
  isDatabaseUnavailable,
  pilotAskers,
  readChatPilot,
  readPilot,
  readSpacePolicy,
  runAsSystem,
} from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { pilotRunChoiceForTurn } from "@secondfire/secondfire/turn-choice";
import { approvedModelCreditOffering } from "../../../model-credits/offerings.js";
import { loadCreditConnection } from "../../../model-credits/routing.js";
import { aiRecipient } from "../../../models/ai-consent.js";
import {
  loadAdminDeploymentConnection,
  matchingAdminDeploymentModel,
  resolveDeploymentModel,
} from "../../../models/deployment-model.js";
import { compatibleEndpointPreset } from "../../../models/endpoints/openai-compatible-url.js";
import { withoutDeclinedModels } from "../../../models/model-ai-recipient.js";
import { readModelCredential } from "../../../models/model-credential-read.js";
import {
  effectiveModelRole,
  memberHoldsUnspentCreditGrant,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  resolveMainModelSettings,
  selectConfiguredModel,
  selectedOrganizationModelConnection,
  withModelDefaults,
} from "../../../models/model-roles.js";
import { parseModelSecret } from "../../../models/model-secret.js";
import type { ModelChoice } from "../../../models/model-selection.js";
import { findConnectedModelCredential } from "../../../models/model-selection.js";
import { listPiCatalog } from "../../../runtime/pi/models/pi-models.js";
import type { RunContext } from "../../assembly/run-context.js";
import type { RunHold } from "../../lifecycle/run-attempt.js";
import { failRunBeforeTurn } from "../../lifecycle/run-lifecycle.js";
import { modelCreditBillingEnabled } from "../../turn/run-model.js";
import { pilotSession } from "./pilot-choice.js";

export type ReceiverDeps = {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load">;
  billingEnabled?: boolean;
  deploymentModelConfigured?: boolean;
  /** The scripted runtime sends nothing to anyone. */
  scripted?: boolean;
};
type Scope = { userId: string; spaceId: string };
/** With `baseUrl`, a model ready to be called: it sends there, whatever is saved now. */
type RunModel = { provider: string; id: string; connectionId?: string; baseUrl?: string };
type Model = Omit<RunModel, "id"> & { modelId: string };

/** The service that receives what a model is sent, and the name people know it by. */
async function receiverOf(
  deps: ReceiverDeps,
  scope: Scope,
  model: Model,
): Promise<Omit<FoundReceiver, "backup"> | null> {
  const { provider } = model;
  const unreadable = (error: unknown) => {
    // Without its connection a model is still disclosed by provider.
    getLogger().warn("pilot.receiver_connection_unreadable", { error });
    return undefined;
  };
  const secret = model.baseUrl
    ? undefined
    : await connectionSecret(deps, scope, model).catch(unreadable);
  const saved = secret?.kind === "openai_compatible" ? secret.baseUrl : undefined;
  const address =
    model.baseUrl ?? (secret ? saved : await installationAddress(deps, model).catch(unreadable));
  const baseUrl = address && URL.canParse(address) ? address : undefined;
  const recipient = aiRecipient({ provider, baseUrl, use: "model" });
  if (!recipient) return null;
  const { key } = recipient;
  if (baseUrl)
    return { key, name: compatibleEndpointPreset(baseUrl)?.name ?? new URL(baseUrl).host };
  const entry = listPiCatalog().find((item) => item.provider === provider);
  if (!entry) return { key, name: recipient.name };
  const name = providerDisplayName(entry, secret?.kind);
  const nameId = name === entry.subscriptionName ? entry.subscriptionNameId : undefined;
  return { key, name, ...(nameId && { nameId }) };
}

/**
 * Whether a run may send to this model: true only while Pilot lasts as it is now, with a yes to
 * the service that receives what the model is sent.
 */
export async function modelSession(ctx: Pick<RunContext, "deps" | "run">, model: RunModel) {
  const receiver = await receiverOf(ctx.deps, ctx.run, { ...model, modelId: model.id });
  // Nobody can have accepted a service that has no name.
  return receiver ? pilotSession(ctx, receiver.key) : async () => false;
}

/** In doubt a Pilot run sends nothing: consent that cannot be read counts as none. */
export function consentUnreadable(error: unknown) {
  getLogger().warn("pilot.consent_unreadable", { error });
  return false as const;
}

/** The installation's own server, for a model that runs without a connection of the person's. */
async function installationAddress(deps: ReceiverDeps, { provider, modelId, connectionId }: Model) {
  if (connectionId && !creditOfferingFromConnectionId(connectionId)) return undefined;
  const offering = approvedModelCreditOffering(provider, modelId);
  if (offering) {
    const { secret } = await loadCreditConnection(deps.prisma, deps.secretStore, offering);
    return secret.kind === "openai_compatible" ? secret.baseUrl : undefined;
  }
  const settings = await deps.prisma.deploymentSettings.findUnique({ where: { id: "default" } });
  const admin = matchingAdminDeploymentModel(settings, provider, modelId);
  return admin
    ? (await loadAdminDeploymentConnection(deps.secretStore, admin.cipher)).baseUrl
    : undefined;
}

async function connectionSecret(deps: ReceiverDeps, scope: Scope, model: Model) {
  const { provider, modelId, connectionId } = model;
  if (connectionId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)) {
    const row = await selectedOrganizationModelConnection(
      deps.prisma,
      scope,
      connectionId,
      provider,
      modelId,
    );
    if (!row) return undefined;
    return parseModelSecret(
      await readModelCredential(deps.secretStore, row.ciphertext, row.secretId, "selection"),
    );
  }
  if (creditOfferingFromConnectionId(connectionId)) return undefined;
  const credential = connectionId
    ? await findModelCredentialById(deps.prisma, scope, connectionId)
    : await findConnectedModelCredential(deps.prisma, deps.secretStore, scope, provider, modelId);
  const row =
    credential &&
    (await deps.prisma.secret.findFirst({
      where: { id: credential.secretId, userId: scope.userId, spaceId: null },
      select: { ciphertext: true },
    }));
  if (!row) return undefined;
  return parseModelSecret(
    await readModelCredential(deps.secretStore, row.ciphertext, credential.secretId, "selection"),
  );
}

/** Each receiver once; one that is ever a first choice is not a backup. */
async function receiversOf(
  deps: ReceiverDeps,
  models: Array<{ scope: Scope; model: Model; backup: boolean }>,
) {
  const found = await Promise.all(
    models.map(async ({ scope, model, backup }) => {
      const receiver = await receiverOf(deps, scope, model);
      return receiver && { ...receiver, backup };
    }),
  );
  return unique(found.filter((receiver) => receiver !== null));
}

function unique(receivers: FoundReceiver[]) {
  const kept = new Map<string, FoundReceiver>();
  for (const receiver of [...receivers].sort((a, b) => Number(a.backup) - Number(b.backup)))
    if (!kept.has(receiver.key)) kept.set(receiver.key, receiver);
  return [...kept.values()];
}

/** The models a member's runs of a bot start on or move to, chosen as a run chooses them. */
async function savedModels(deps: ReceiverDeps, scope: Scope & { botId: string }, own: ModelChoice) {
  const { prisma, secretStore } = deps;
  const deployment = deps.deploymentModelConfigured ? resolveDeploymentModel() : null;
  const [policy, { main, mainRole }, settings, billing, computer] = await Promise.all([
    readSpacePolicy(prisma, scope.spaceId),
    resolveMainModelSettings(deps, scope),
    prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
    modelCreditBillingEnabled(deps),
    appliedModelRole(prisma, scope, "computer"),
  ]);
  const override: ModelChoice = policy.model
    ? { modelProvider: policy.model.provider, modelId: policy.model.modelId, thinkingLevel: null }
    : own;
  const overrideCredential =
    override.modelProvider && override.modelId
      ? await findConnectedModelCredential(
          prisma,
          secretStore,
          scope,
          override.modelProvider,
          override.modelId,
          { preferredCredentialId: override.modelCredentialId },
        )
      : null;
  const defaults = {
    settings,
    deployment,
    unspentCreditGrant: billing && (await memberHoldsUnspentCreditGrant(prisma, scope)),
  };
  const selected = selectConfiguredModel({
    override,
    overrideCredential,
    main,
    hostedProvider: billing ? resolveDeploymentModel().provider : undefined,
    defaults,
  });
  const company = await pilotRunChoiceForTurn(prisma, scope, override, {
    pinned: false,
    connected: Boolean(overrideCredential),
    preferred: Boolean(main),
    deploymentProvider: deployment?.provider,
  });
  if (company) Object.assign(selected, company);
  const connectionId = selected.connectionId ?? selected.credential?.id;
  const fixed =
    policy.model ||
    selected.fixedPersonalConnection ||
    connectionId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX);
  const backups = fixed
    ? []
    : await withoutDeclinedModels(
        deps,
        scope,
        (mainRole
          ? withModelDefaults(mainRole, "main", defaults)
          : await effectiveModelRole(prisma, scope, "main", defaults)
        ).backups,
      );
  const saved = (
    choice: Parameters<typeof modelRoleConnectionId>[0] & Omit<Model, "connectionId">,
  ) => ({
    provider: choice.provider,
    modelId: choice.modelId,
    connectionId: modelRoleConnectionId(choice),
  });
  // Screen work runs on the first computer model that starts, on the member's own connections.
  const screen = computer.primary ? [computer.primary, ...computer.backups] : [];
  return [
    ...(selected.provider
      ? [{ model: { provider: selected.provider, modelId: selected.id ?? "", connectionId } }]
      : []),
    ...screen.map((choice, index) => ({ model: saved(choice), backup: index > 0 })),
    ...backups.map((choice) => ({ model: saved(choice), backup: true })),
  ].map((found) => ({ backup: false, ...found, scope }));
}

/**
 * Whom Pilot sends a bot's screen, for the tasks of everyone who uses it: a manager accepts for
 * all of them. With `only`, for the caller's own tasks.
 */
export const pilotReceivers = (
  deps: ReceiverDeps,
  actor: Scope,
  botId: string,
  only = false,
): Promise<FoundReceiver[]> =>
  runAsSystem("find who receives a bot's screen", async () => {
    if (deps.scripted) return [];
    const { prisma } = deps;
    const { spaceId } = actor;
    const [bot, askers] = await Promise.all([
      prisma.bot.findFirstOrThrow({
        where: { id: botId, spaceId },
        select: {
          modelProvider: true,
          modelId: true,
          thinkingLevel: true,
          modelCredentialId: true,
        },
      }),
      pilotAskers(prisma, { ...actor, botId }, only),
    ]);
    const models = await Promise.all(
      askers.map(({ userId, ...own }) =>
        savedModels(
          deps,
          { spaceId, userId, botId },
          (own.modelProvider && own.modelId ? own : bot) as ModelChoice,
        ),
      ),
    );
    return receiversOf(deps, models.flat());
  });

const withTold = (receivers: FoundReceiver[], told: string[]): PilotReceiver[] =>
  receivers.map((receiver) => ({ ...receiver, told: told.includes(receiver.key) }));

/** A bot's Pilot for its manager, with who receives the screen. */
export async function readPilotSetting(
  deps: ReceiverDeps,
  actor: Scope,
  botId: string,
): Promise<SecondfirePilot> {
  const pilot = await readPilot(deps.prisma, actor, botId);
  if (!pilot.admitted && !pilot.on) return { ...pilot, receivers: [] };
  const [receivers, activation] = await Promise.all([
    pilotReceivers(deps, actor, botId),
    freefallAccess.pilotActivation(deps.prisma, { spaceId: actor.spaceId, botId }),
  ]);
  return { ...pilot, receivers: withTold(receivers, activation?.told ?? []) };
}

/** Pilot in a chat the caller may stop, with the bots whose next task waits for a yes. */
export async function readPilotChat(
  deps: ReceiverDeps,
  actor: Scope,
  chat: { threadId: string; botIds: string[] },
): Promise<SecondfireChatPilot> {
  const [state, bots] = await Promise.all([
    readChatPilot(deps.prisma, { spaceId: actor.spaceId, ...chat }),
    chatPilotBots(deps.prisma, actor, chat.botIds),
  ]);
  const untold = await Promise.all(
    bots.map(async ({ botId, name, manager, told }) => {
      const receivers = await pilotReceivers(deps, actor, botId, !manager);
      return { botId, name, manager, receivers: withTold(receivers, told) };
    }),
  );
  return {
    ...state,
    untold: untold.filter(({ receivers }) => receivers.some(({ told }) => !told)),
  };
}

/**
 * The models of these that nobody accepted as receivers of the bot's screen: none for a run that
 * is not Pilot's, all of them for a Pilot run that Pilot no longer holds for.
 */
async function untoldModels<T>(
  deps: ReceiverDeps,
  run: RunHold["run"],
  choices: T[],
  modelOf: (choice: T) => Model,
) {
  if (!(await freefallAccess.beganWithPilot(deps.prisma, run))) return [];
  const activation = await freefallAccess
    .pilotActivation(deps.prisma, run)
    .catch((error: unknown) => {
      // An outage starts nothing either, and the run waits for it to end.
      if (isDatabaseUnavailable(error)) throw error;
      return consentUnreadable(error);
    });
  if (!activation) return choices;
  const accepted = await Promise.all(
    choices.map(async (choice) => {
      const receiver = await receiverOf(deps, run, modelOf(choice));
      return receiver !== null && activation.told.includes(receiver.key);
    }),
  );
  return choices.filter((_choice, index) => !accepted[index]);
}

/** A Pilot run never moves to a backup that nobody accepted as a receiver of the screen. */
export async function toldBackups<
  T extends Parameters<typeof modelRoleConnectionId>[0] & Omit<Model, "connectionId">,
>({ deps, run }: Pick<RunHold, "deps" | "run">, choices: T[]) {
  const untold = await untoldModels(deps, run, choices, (choice) => ({
    ...choice,
    connectionId: modelRoleConnectionId(choice),
  }));
  return choices.filter((choice) => !untold.includes(choice));
}

/**
 * Before the model of a Pilot run sees anything, the chat's earlier screens included: a run
 * whose models would send the screen to someone nobody accepted ends here, and so does one that
 * Pilot no longer holds for.
 */
export async function holdForReceivers(
  hold: RunHold,
  parts: {
    records: { bot: { name: string } };
    capabilities: Record<"mainRunModel", RunModel> & { computerModel?: RunModel };
  },
) {
  const { deps, run, workerId, fence, attempt } = hold;
  if (deps.runtime.describe().capabilities.scripted) return false;
  const { mainRunModel, computerModel } = parts.capabilities;
  const models = [mainRunModel, ...(computerModel ? [computerModel] : [])];
  const untold = await untoldModels(deps, run, models, (model) => ({
    ...model,
    modelId: model.id,
  }));
  if (!untold.length) return false;
  await failRunBeforeTurn(
    deps,
    run,
    parts.records.bot.name,
    { attemptId: attempt.id, workerId, fence },
    PILOT_HELD_RUN_ERROR,
    // It is not a fault: a routine keeps its schedule, and says it once while it waits.
    { silent: await holdPilotRun(deps.prisma, run.id).catch(() => false) },
  );
  return true;
}
