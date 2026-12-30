import { ClientError } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { findDefaultVoiceCredential } from "@secondfire/db";
import { isVoiceProviderId } from "../voice/voice-factory.js";
import type { VoiceProviderDefinition } from "../voice/voice-provider-descriptor.js";
import { knownVoiceProvider } from "../voice/voice-providers.js";

export class PhoneModelError extends ClientError {
  constructor(message: string) {
    super("BAD_REQUEST", message, "PHONE_MODEL_UNAVAILABLE");
  }
}

/** Lets providers that speak through an agent of their own carry phone calls. Off by default. */
export const phoneAgentVoices = () => process.env.SECONDFIRE_PHONE_AGENT_VOICES === "1";

export function carriesPhoneCalls(definition: VoiceProviderDefinition) {
  if (definition.catalog.realtimeOnly) return false;
  return !definition.personalLiveOnly || (!!definition.phoneAgents && phoneAgentVoices());
}

export async function phoneModelError(
  prisma: PrismaClient,
  userId: string,
  choice: { provider: string; realtimeModel: string } | null,
) {
  const definition = choice && knownVoiceProvider(choice.provider);
  const appOnly = definition && !carriesPhoneCalls(definition);
  const model = choice?.realtimeModel;
  const entry = definition?.catalog.realtimeModels?.find(({ id }) => id === model);
  if (
    !choice ||
    !definition?.catalog.realtime ||
    !isVoiceProviderId(choice.provider) ||
    appOnly ||
    (model && (!entry || entry.modelProvider || definition.appOnlyModel?.(model)))
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { locale: true } });
    const italian = user?.locale?.split("-")[0] === "it";
    if (!choice)
      return new PhoneModelError(
        italian
          ? "Collega una voce personale in Impostazioni → Voce per telefonare."
          : "Connect your own voice provider in Voice settings to make phone calls.",
      );
    if (appOnly)
      return new PhoneModelError(
        italian
          ? `${definition.catalog.name} funziona solo nell’app. Per telefonare scegli un altro fornitore in Impostazioni → Voce.`
          : `${definition.catalog.name} works only in the app. Choose another provider in Voice settings to make phone calls.`,
      );
    return new PhoneModelError(
      italian
        ? `${entry?.label ?? "Il modello selezionato"} non può telefonare. Scegli un modello compatibile in Impostazioni → Voce → Modello per le chiamate.`
        : `${entry?.label ?? "The selected voice model"} cannot make phone calls. Choose a compatible Call model in Voice settings.`,
    );
  }
  return undefined;
}

export async function checkPhoneModel(
  prisma: PrismaClient,
  owner: { userId: string; spaceId: string },
) {
  const error = await phoneModelError(
    prisma,
    owner.userId,
    await findDefaultVoiceCredential(prisma, owner),
  );
  return error ? { error: error.message } : undefined;
}
