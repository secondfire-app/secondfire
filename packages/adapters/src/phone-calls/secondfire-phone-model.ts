import type { PrismaClient } from "@rakazo/db";
import { findDefaultVoiceCredential } from "@rakazo/db";
import { isVoiceProviderId } from "../voice/voice-factory.js";
import { knownVoiceProvider } from "../voice/voice-providers.js";

export function phoneModelError(choice: { provider: string; realtimeModel: string } | null) {
  const definition = choice && knownVoiceProvider(choice.provider);
  const model = choice?.realtimeModel;
  const entry = definition?.catalog.realtimeModels?.find(({ id }) => id === model);
  if (
    !choice ||
    !definition?.catalog.realtime ||
    !isVoiceProviderId(choice.provider) ||
    definition.personalLiveOnly ||
    (model && (!entry || entry.modelProvider || definition.appOnlyModel?.(model)))
  ) {
    return `${entry?.label ?? "The selected voice model"} cannot make phone calls. Choose a phone-compatible model in Voice settings.`;
  }
  return undefined;
}

export async function checkPhoneModel(
  prisma: PrismaClient,
  owner: { userId: string; spaceId: string },
) {
  const error = phoneModelError(await findDefaultVoiceCredential(prisma, owner));
  return error ? { error } : undefined;
}
