import {
  assertOpenAISpeech,
  directSpeechServer,
  openAiCompatibleVoiceServer,
  voiceCatalogEntry,
} from "@secondfire/adapters";
import { ClientError } from "@secondfire/core";

// A single preference selects calls, transcription and speech. Mark new call-only
// choices in the existing speech override without changing keys or old clients.
const callsOnly = "secondfire-calls-only";
type Server = { endpoint: string; ttsModel: string };

export function endingSpeech(provider: string, server?: Server) {
  return (
    voiceCatalogEntry(provider)?.endingSpeech ||
    directSpeechServer(server?.endpoint, server?.ttsModel)
  );
}

export function savedSpeechModel(
  provider: string,
  server: Server | undefined,
  previous: { isDefault: boolean; speechModel?: string | null } | null,
  model?: string | null,
  changed = false,
) {
  if (!endingSpeech(provider, server)) return model === callsOnly ? null : model;
  return previous?.isDefault && !changed ? previous.speechModel : callsOnly;
}

export function displayedSpeechModel(model?: string | null) {
  return model === callsOnly ? "" : (model ?? "");
}

type SpeechTarget = {
  cred: { provider: string; speechModel?: string | null };
  apiKey: string;
};

export function endingSpeechTarget(target: SpeechTarget) {
  const { provider } = target.cred;
  return endingSpeech(
    provider,
    voiceCatalogEntry(provider)?.serverEndpoint
      ? openAiCompatibleVoiceServer(target.apiKey)
      : undefined,
  );
}

export function checkReadAloud(target: SpeechTarget) {
  const { speechModel } = target.cred;
  if (!endingSpeechTarget(target)) return false;
  assertOpenAISpeech();
  if (speechModel === callsOnly)
    throw new ClientError(
      "BAD_REQUEST",
      "Choose another provider in Voice settings to read messages aloud.",
      "READ_ALOUD_UNAVAILABLE",
    );
  return true;
}
