import { ConnectionSetupError } from "../integrations/connection-setup-error.js";
import { normalizeOpenAiCompatibleBaseUrl } from "./openai-compatible-ui.js";
import type { VoiceCatalogEntry, VoiceCredential } from "./voice.js";

/** Older cached catalogs can contain references to a personal key or a sign-in. */
export function companyVoiceCatalog(entries: readonly VoiceCatalogEntry[]) {
  return entries.flatMap((entry) => {
    if (entry.id === "macos") return [entry];
    const modelConnections = entry.modelConnections?.filter((choice) =>
      /^[a-f0-9]{64}$/.test(choice.id),
    );
    return modelConnections?.length ? [{ ...entry, modelConnections, modelSignIn: undefined }] : [];
  });
}

/** A cached key or a retired model must never appear as an active company voice. */
export function companyVoiceCredentials(
  catalog: readonly VoiceCatalogEntry[],
  saved: readonly VoiceCredential[],
) {
  return saved.filter((credential) =>
    catalog.some(
      (entry) =>
        entry.id === credential.provider &&
        (entry.id === "macos" ||
          (!credential.hasKey &&
            entry.modelConnections?.some((choice) => choice.id === credential.modelCredentialId))),
    ),
  );
}

/** Only a local voice or an explicitly named company model may be selected in Team. */
export function voiceConnectionForm(input: {
  entry: Pick<VoiceCatalogEntry, "id" | "keyless" | "modelConnections" | "modelSignIn"> | undefined;
  credential: Pick<VoiceCredential, "hasKey" | "modelCredentialId"> | undefined;
  apiKey: string;
  baseUrl: string;
}): {
  linked: boolean;
  /** The key form can be sent. */
  canConnect: boolean;
  modelConnections: { id: string; label: string }[];
  modelSignIn: string | undefined;
} {
  const choices =
    input.entry?.modelConnections?.filter((choice) => /^[a-f0-9]{64}$/.test(choice.id)) ?? [];
  const bound = input.credential?.modelCredentialId;
  const linked =
    input.credential?.hasKey === false && choices.some((choice) => choice.id === bound);
  return {
    linked,
    canConnect: input.entry?.id === "macos",
    modelConnections: linked ? choices.filter((choice) => choice.id !== bound) : choices,
    modelSignIn: undefined,
  };
}

/** The saved vocabulary belongs to the server that receives the recording. */
export function savedVoiceTranscriptionVocabulary(
  credential:
    | Pick<VoiceCredential, "endpoint" | "sttEndpoint" | "transcriptionVocabulary">
    | undefined,
  baseUrl: string,
  sttBaseUrl: string,
): string {
  if (!credential?.transcriptionVocabulary) return "";
  const savedEndpoint = credential.sttEndpoint || credential.endpoint;
  try {
    return normalizeOpenAiCompatibleBaseUrl(sttBaseUrl.trim() || baseUrl) === savedEndpoint
      ? credential.transcriptionVocabulary
      : "";
  } catch (error) {
    // The user may still be typing the address.
    if (error instanceof ConnectionSetupError) return "";
    throw error;
  }
}
