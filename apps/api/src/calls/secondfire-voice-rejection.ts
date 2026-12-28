import { VoiceAccountError } from "@secondfire/adapter-kit";
import { voiceCatalogEntry } from "@secondfire/adapters";

export function rejectedVoiceConnection(provider: string, keyAdvice?: string) {
  const entry = voiceCatalogEntry(provider);
  return entry?.modelConnectionOnly
    ? new VoiceAccountError(undefined, `Sign in to ${entry.name} again in Models settings.`)
    : new VoiceAccountError(
        "VOICE_KEY_REJECTED",
        keyAdvice ??
          `${entry?.name ?? provider} didn't accept the Models connection for voice. Paste an API key.`,
      );
}
