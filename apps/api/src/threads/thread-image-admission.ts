import { ORPCError } from "@orpc/server";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { CodexLiveCatalog, KoalaModelGateway } from "@rakazo/adapters";
import {
  CHATGPT_OAUTH_PROVIDER,
  codexLiveModel,
  companyModelForChoice,
  connectionModelSettings,
  KoalaModelDeniedError,
  knownModelImageInput,
  koalaCredentialTarget,
  koalaGateway,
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
import { MODEL_IMAGE_INPUT_ERROR, MODEL_IMAGE_INPUT_UNKNOWN } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { withKoalaModelSubject } from "@rakazo/db";

import { koalaImageModelChoice } from "../koala-image-model-choice.js";

type ModelChoice = {
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
  modelCredentialId?: string | null;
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
  return withKoalaModelSubject(
    { spaceId: actor.spaceId, userId: actor.userId, botId },
    async () => {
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
          ? await koalaImageModelChoice(
              prisma,
              actor,
              botId,
              bot,
              run,
              groupId,
              configuration.secrets,
            )
          : run
            ? runModelChoice(run, bot)
            : bot;
      if (override.unavailableReason)
        throw new ORPCError("BAD_REQUEST", { message: override.unavailableReason });
      const selected = selectConfiguredModel({
        override,
        overrideCredential: null,
        main: await resolveMemberMainModel({ prisma, secretStore: configuration?.secrets }, actor),
        defaults: {
          settings: await prisma.deploymentSettings.findUnique({ where: { id: "default" } }),
          deployment: configuration?.deployment ?? null,
        },
        hostedProvider: configuration?.hostedProvider,
      });
      const provider = running ? run.modelProvider : selected.provider;
      const id = running ? run.modelId : selected.id;

      const explicitChoice = Boolean(override.modelProvider && override.modelId);
      const companyId =
        provider && id && explicitChoice
          ? await companyModelForChoice(prisma, actor, provider, id, override.credentialId)
          : selected.connectionId;
      const organizationConnection =
        provider && id && companyId?.startsWith(ORGANIZATION_MODEL_CONNECTION_PREFIX)
          ? await selectedOrganizationModelConnection(prisma, actor, companyId, provider, id)
          : null;
      const secret =
        configuration && organizationConnection
          ? await readModelSecret(configuration.secrets, organizationConnection)
          : undefined;
      try {
        await gateway.check({
          ...actor,
          botId,
          ...koalaCredentialTarget(secret, !!organizationConnection),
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
      if ((explicitChoice || companyId) && !organizationConnection)
        throw new ORPCError("CONFLICT", {
          message: "Il modello aziendale scelto non è disponibile.",
          data: { reason: "model_image_input_unsupported" },
        });
      let supportsImages = knownModelImageInput(provider, id);
      if (organizationConnection && supportsImages === undefined) {
        supportsImages = secret
          ? connectionModelSettings(secret, provider, id, {
              defaultModel: organizationConnection.modelId,
              supportsImages: organizationConnection.supportsImages,
            }).images
          : organizationConnection.modelId === id
            ? organizationConnection.supportsImages
            : undefined;
      }
      if (
        provider === CHATGPT_OAUTH_PROVIDER &&
        configuration?.codexCatalog &&
        companyId &&
        organizationConnection
      ) {
        const live = secret
          ? await codexLiveModel(configuration.codexCatalog, companyId, secret, id, {
              waitMs: 0,
            }).catch(() => undefined)
          : undefined;
        if (live?.supportsImages !== undefined) supportsImages = live.supportsImages;
      }
      const unknownInput = supportsImages === undefined && !runtimeModelAcceptsImages(provider, id);
      if (supportsImages === false || unknownInput)
        throw new ORPCError("CONFLICT", {
          message: unknownInput ? MODEL_IMAGE_INPUT_UNKNOWN : MODEL_IMAGE_INPUT_ERROR,
          data: { reason: "model_image_input_unsupported" },
        });
    },
  );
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
