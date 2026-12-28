import type { AgentRunModel } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { modelCredentialProviderFilter } from "@secondfire/db";
import { canUsePilotModel, companyModelIds, personalConnectionsEnabled } from "../model-grants.js";
import { pilotEnabled } from "../runtime.js";
import {
  configuredLocalModels,
  configuredReasoningModels,
  pilotModelConfigured,
} from "./config.js";

type Choice = {
  modelProvider?: string | null;
  modelId?: string | null;
  thinkingLevel?: string | null;
};

const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export function pilotRunChoiceForTurn(
  prisma: PrismaClient,
  run: { userId: string; spaceId: string; botId: string },
  choice: Choice,
  options: {
    pinned: boolean;
    connected: boolean;
    preferred: boolean;
    deploymentProvider: string | undefined;
  },
) {
  if (options.pinned || options.connected) return;
  if (
    choice.modelProvider !== "local" &&
    (choice.modelProvider ||
      options.preferred ||
      (options.deploymentProvider !== undefined && options.deploymentProvider !== "local"))
  ) {
    return;
  }
  return pilotRunChoice(prisma, run, choice);
}

export async function pilotRunChoice(
  prisma: PrismaClient,
  run: { userId: string; spaceId: string; botId: string },
  choice: Choice,
) {
  if (
    !pilotEnabled() ||
    !configuredLocalModels().length ||
    (choice.modelProvider && choice.modelProvider !== "local") ||
    (choice.modelId && !pilotModelConfigured(choice.modelId))
  )
    return;
  const ids = await companyModelIds(prisma, run, run.botId);
  const preferred = process.env.PI_DEFAULT_MODEL?.trim();
  const id = choice.modelId ?? (preferred && ids.has(preferred) ? preferred : [...ids].sort()[0]);
  const available =
    id && ids.has(id) && (!choice.modelProvider || choice.modelProvider === "local");
  return {
    provider: "local",
    id: available ? id : null,
    error: available ? undefined : "Il modello deve essere concesso alla persona e all’agente.",
    credential: null,
    thinkingLevel: levels.find((level) => level === choice.thinkingLevel) ?? null,
    connectionId: undefined,
    fixedPersonalConnection: false,
  };
}

export async function validatePilotBotModel(
  prisma: PrismaClient,
  actor: { userId: string; spaceId: string },
  botId: string | undefined,
  input: {
    provider: string | null;
    model: string | null;
    thinkingLevel?: string | null;
    credentialId?: string | null;
  },
): Promise<
  | { ok: true; thinkingLevel: NonNullable<AgentRunModel["thinkingLevel"]> | null }
  | { ok: false; error: string }
  | undefined
> {
  if (!pilotEnabled()) return;
  if (!(await personalConnectionsEnabled(prisma, actor))) {
    const personal =
      Boolean(input.credentialId) ||
      (input.provider !== null &&
        input.provider !== "local" &&
        (await prisma.userModelCredential.findFirst({
          where: {
            userId: actor.userId,
            provider: modelCredentialProviderFilter(input.provider),
          },
          select: { id: true },
        })) !== null);
    if (personal) return { ok: false, error: "L’azienda ha disattivato i modelli personali." };
  }
  if (
    (input.provider && input.provider !== "local") ||
    (input.model && !pilotModelConfigured(input.model))
  )
    return;
  const { model, provider, credentialId, thinkingLevel } = input;
  if (
    credentialId ||
    (model &&
      (provider !== "local" ||
        !botId ||
        !(await canUsePilotModel(prisma, { ...actor, botId, modelId: model }))))
  ) {
    return { ok: false, error: "Il modello deve essere concesso alla persona e all’agente." };
  }
  const level = levels.find((value) => value === thinkingLevel);
  const effective = model ?? (botId && (await pilotRunChoice(prisma, { ...actor, botId }, {}))?.id);
  if (thinkingLevel && (!level || !effective || !configuredReasoningModels().includes(effective))) {
    return { ok: false, error: "Lo sforzo scelto non è disponibile per questo modello." };
  }
  return { ok: true, thinkingLevel: level ?? null };
}
