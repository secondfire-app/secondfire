import { ConnectionSetupError } from "../integrations/connection-setup-error.js";
import { normalizeOpenAiCompatibleBaseUrl } from "./openai-compatible-ui.js";
import type { VoiceCatalogEntry, VoiceCredential } from "./voice.js";
import { MIN_VOICE_API_KEY_LENGTH } from "./voice.js";

const CONNECTION_FIELDS = [
  "speechModel",
  "baseUrl",
  "ttsModel",
  "sttModel",
  "sttBaseUrl",
  "transcriptionVocabulary",
] as const;

export type VoiceDraftField = "voiceId" | (typeof CONNECTION_FIELDS)[number];
type VoiceConnectionDraft = Record<
  (typeof CONNECTION_FIELDS)[number] | "apiKey" | "sttApiKey",
  string | undefined
>;

export function remainingVoiceDraftEdits(
  edited: ReadonlySet<VoiceDraftField>,
  sent: VoiceConnectionDraft,
  current: VoiceConnectionDraft,
): Set<VoiceDraftField> {
  const remaining = new Set(edited);
  for (const field of CONNECTION_FIELDS) {
    if (current[field] === sent[field]) remaining.delete(field);
  }
  // Keep new keys and vocabulary with the endpoints they were entered for.
  const vocabularyChanged = current.transcriptionVocabulary !== sent.transcriptionVocabulary;
  if (vocabularyChanged || current.apiKey !== sent.apiKey) remaining.add("baseUrl");
  if (vocabularyChanged || current.sttApiKey !== sent.sttApiKey) remaining.add("sttBaseUrl");
  return remaining;
}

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
  entry:
    | Pick<
        VoiceCatalogEntry,
        "id" | "keyless" | "serverEndpoint" | "modelConnections" | "modelSignIn"
      >
    | undefined;
  credential:
    | (Pick<VoiceCredential, "hasKey" | "modelCredentialId"> &
        Partial<Pick<VoiceCredential, "endpoint">>)
    | undefined;
  apiKey: string;
  baseUrl: string;
}): {
  linked: boolean;
  /** The key form can be sent. */
  canConnect: boolean;
  serverEndpoint: boolean;
  minKeyLength: number;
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
    serverEndpoint: false,
    minKeyLength: input.entry?.id === "macos" ? 0 : MIN_VOICE_API_KEY_LENGTH,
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

export function selectVoiceProvider(
  catalog: VoiceCatalogEntry[],
  ...preferred: (string | null | undefined)[]
): string {
  return preferred.find((id) => catalog.some((entry) => entry.id === id)) ?? catalog[0]?.id ?? "";
}

/** Open Voice settings can be refreshed again before a previous read has settled. */
export function observeVoiceSettingsRead(
  read: Promise<void>,
  options: {
    isCurrent: () => boolean;
    isCancelled: (error: unknown) => boolean;
    bestEffort: (label: string, attempt: Promise<unknown>) => Promise<unknown>;
    onError: (error: unknown) => void;
    onSettled: () => void;
  },
): void {
  void read
    .catch((error: unknown) => {
      if (options.isCancelled(error)) return;
      if (options.isCurrent()) options.onError(error);
      else return options.bestEffort("read superseded voice settings", Promise.reject(error));
    })
    .finally(() => {
      if (options.isCurrent()) options.onSettled();
    });
}
