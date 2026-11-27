import { ORPCError } from "@orpc/server";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { CodexLiveCatalog, KoalaModelGateway } from "@rakazo/adapters";
import {
  CHATGPT_OAUTH_PROVIDER,
  codexLiveModel,
  connectionModelSettings,
  findConnectedModelCredential,
  KoalaModelDeniedError,
  knownModelImageInput,
  koalaCredentialTarget,
  koalaGateway,
  memberOrganizationMainModel,
  modelAcceptsImageInput,
  modelProviderAllowed,
  modelProviderAllowlist,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  parseModelSecret,
  resolveMemberMainModel,
  runModelChoice,
  runtimeModelAcceptsImages,
  selectConfiguredModel,
  selectedOrganizationModelConnection,
} from "@rakazo/adapters";
import type { Actor, MessageBlock } from "@rakazo/contracts";
import { OPENAI_COMPATIBLE_PROVIDER_ID } from "@rakazo/contracts";
import { MODEL_IMAGE_INPUT_ERROR, MODEL_IMAGE_INPUT_UNKNOWN } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { appliedModelRole, findModelCredential, findModelCredentialById } from "@rakazo/db";

import { koalaImageModelChoice } from "../koala-image-model-choice.js";

type ModelChoice = {
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
};
export type ImageAdmissionRun = ModelChoice & {
  status: string;
  modelPinned?: boolean;
  trigger?: string | null;
  sourceMessageId?: string | null;
};

/** Never refresh credentials while admitting a send. A supplied Codex catalog may answer image input. */
export async function assertThreadImageInput(
  prisma: PrismaClient,
  actor: Actor,
  botId: string,
  blocks: MessageBlock[],
  run?: ImageAdmissionRun,
  configuration?: {
    secrets: Pick<SecretStore, "load">;
    deployment: { provider: string; model: string } | null;
    hostedProvider?: string;
    codexCatalog?: CodexLiveCatalog;
  },
  groupId: string | null = null,
  gateway: KoalaModelGateway = koalaGateway(prisma),
) {
  if (!blocks.some((block) => block.kind === "image")) return;
  const bot = await prisma.bot.findFirst({
    where: { id: botId, spaceId: actor.spaceId },
    select: { modelProvider: true, modelId: true, thinkingLevel: true },
  });
  if (!bot) return;
  // A running turn has already selected its model, including any backup switch.
  const running = run?.status === "running" && run.modelProvider && run.modelId;
  const override: Awaited<ReturnType<typeof koalaImageModelChoice>> = running
    ? run
    : configuration
      ? await koalaImageModelChoice(prisma, actor, botId, bot, run, groupId, configuration.secrets)
      : run
        ? runModelChoice(run, bot)
        : bot;
  if (override.unavailableReason)
    throw new ORPCError("BAD_REQUEST", { message: override.unavailableReason });
  const overrideCredential =
    override.credential ??
    (override.modelProvider && override.modelId
      ? configuration
        ? await findConnectedModelCredential(
            prisma,
            configuration.secrets,
            actor,
            override.modelProvider,
            override.modelId,
            { credentialId: override.credentialId },
          )
        : await findModelCredential(prisma, actor, override.modelProvider, override.modelId)
      : null);
  const selected = selectConfiguredModel({
    override,
    overrideCredential,
    main: configuration
      ? await resolveMemberMainModel({ prisma, secretStore: configuration.secrets }, actor)
      : await mainModelWithoutSecrets(prisma, actor),
    defaults: {
      settings: await prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
      deployment: configuration?.deployment ?? null,
    },
    hostedProvider: configuration?.hostedProvider,
  });
  const provider = running ? run.modelProvider : selected.provider;
  const id = running ? run.modelId : selected.id;

  const organizationConnection =
    provider &&
    id &&
    selected.provider === provider &&
    selected.id === id &&
    selected.connectionId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)
      ? await selectedOrganizationModelConnection(
          prisma,
          actor,
          selected.connectionId,
          provider,
          id,
        )
      : undefined;
  const credential =
    organizationConnection !== undefined
      ? null
      : running
        ? overrideCredential
        : selected.credential;
  const secret = configuration
    ? organizationConnection
      ? await readModelSecret(configuration.secrets, organizationConnection)
      : credential
        ? await loadModelSecret(prisma, configuration.secrets, actor, credential)
        : undefined
    : undefined;
  try {
    await gateway.check({
      ...actor,
      botId,
      ...koalaCredentialTarget(secret, !!credential || !!organizationConnection),
      provider: provider ?? "",
      model: id ?? "",
      purpose: "verifica immagine",
    });
  } catch (error) {
    if (error instanceof KoalaModelDeniedError)
      throw new ORPCError("BAD_REQUEST", { message: error.message });
    throw error;
  }
  if (!provider || !id) return;
  // A refused provider's run fails with the allowlist's own refusal, so it is not probed here.
  if (!modelProviderAllowed(modelProviderAllowlist(), provider)) return;
  let supportsImages = knownModelImageInput(provider, id);
  if (organizationConnection && supportsImages === undefined) {
    supportsImages = secret
      ? connectionModelSettings(secret, provider, id, {
          defaultModel: id,
          supportsImages: organizationConnection.supportsImages,
        }).images
      : (organizationConnection.supportsImages ?? undefined);
  }
  if (supportsImages === undefined && configuration && credential) {
    // A model the catalog cannot describe reads images when its settings say so; without
    // one its capability is unknown, so the user is asked to configure it.
    if (secret) {
      const settings = connectionModelSettings(secret, provider, id, {
        defaultModel: credential.defaultModel,
        supportsImages: await legacyImageInput(prisma, actor, credential.id),
      });
      supportsImages =
        provider === OPENAI_COMPATIBLE_PROVIDER_ID
          ? modelAcceptsImageInput(provider, id, settings.images) || settings.images
          : settings.images;
    }
  }
  if (provider === CHATGPT_OAUTH_PROVIDER && configuration?.codexCatalog && credential) {
    const live = secret
      ? await codexLiveModel(configuration.codexCatalog, actor.userId, secret, id, {
          waitMs: 0,
        }).catch(() => undefined)
      : undefined;
    if (live?.supportsImages !== undefined) supportsImages = live.supportsImages;
  }
  const unknownInput =
    organizationConnection === null ||
    (supportsImages === undefined && !runtimeModelAcceptsImages(provider, id));
  if (supportsImages === false || unknownInput)
    throw new ORPCError("CONFLICT", {
      message: unknownInput ? MODEL_IMAGE_INPUT_UNKNOWN : MODEL_IMAGE_INPUT_ERROR,
      data: { reason: "model_image_input_unsupported" },
    });
}

/** An unreadable secret describes nothing, so the model's image input stays unknown. */
async function loadModelSecret(
  prisma: PrismaClient,
  secrets: Pick<SecretStore, "load">,
  actor: Actor,
  credential: { secretId: string },
) {
  const row = await prisma.secret.findFirst({
    where: { id: credential.secretId, userId: actor.userId, spaceId: null },
  });
  return row
    ? readModelSecret(secrets, { ciphertext: row.ciphertext, secretId: row.id })
    : undefined;
}

async function readModelSecret(
  secrets: Pick<SecretStore, "load">,
  row: { ciphertext: string; secretId: string },
) {
  try {
    return parseModelSecret(await secrets.load(row.ciphertext, row.secretId));
  } catch {
    return undefined;
  }
}

/** Connections saved before per-model image settings recorded the capability on the row. */
async function legacyImageInput(prisma: PrismaClient, actor: Actor, credentialId: string) {
  return (
    await prisma.userModelCredential.findFirst({
      where: { id: credentialId, userId: actor.userId },
      select: { supportsImages: true },
    })
  )?.supportsImages;
}

/** The main model as resolveMemberMainModel picks it, without reading secrets. */
async function mainModelWithoutSecrets(prisma: PrismaClient, actor: Actor) {
  const organization = await memberOrganizationMainModel(prisma, actor);
  if (organization) return organization;
  const { primary } = await appliedModelRole(prisma, actor, "main");
  if (!primary) return null;
  return {
    ...primary,
    credential: primary.creditOfferingId
      ? null
      : primary.credentialId
        ? await findModelCredentialById(prisma, actor, primary.credentialId, primary.provider)
        : await findModelCredential(prisma, actor, primary.provider, primary.modelId),
  };
}
