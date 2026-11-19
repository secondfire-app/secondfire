import { ORPCError } from "@orpc/server";
import type { VoiceTranscribeRequest } from "@rakazo/adapter-kit";
import type { DefaultTranscription } from "@rakazo/adapters";
import {
  createVoiceProvider,
  koalaGateway,
  MAX_TRANSCRIBE_BYTES,
  OPENAI_COMPATIBLE_VOICE_PROVIDER_ID,
  serializeOpenAiCompatibleVoiceSecret,
  voiceCatalogEntry,
} from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { voiceContext } from "./calls/voice.js";

// All fallback requests share two slots, with one per person across their Spaces.
const activeUsers = new Set<string>();

export class DefaultTranscriptionError extends Error {
  readonly status: 429 | 503;

  constructor(readonly code: "DEFAULT_TRANSCRIPTION_BUSY" | "DEFAULT_TRANSCRIPTION_UNAVAILABLE") {
    const busy = code === "DEFAULT_TRANSCRIPTION_BUSY";
    super(
      busy
        ? "Still transcribing. Try again shortly."
        : "Transcription is temporarily unavailable. Try again shortly.",
    );
    this.status = busy ? 429 : 503;
  }
}

/** Fork-only dictation fallback; undefined leaves the original personal-provider path intact. */
export async function transcribeDefault(
  deps: { prisma?: PrismaClient; env?: { defaultTranscription?: DefaultTranscription } },
  actor: Pick<Actor, "userId" | "spaceId">,
  input: Omit<VoiceTranscribeRequest, "apiKey"> & { purpose?: "call" },
  loaded: { cred: { provider: string } } | null,
): Promise<{ text: string } | undefined> {
  const fallback = deps.env?.defaultTranscription;
  if (
    !fallback ||
    input.purpose === "call" ||
    (loaded && voiceCatalogEntry(loaded.cred.provider)?.transcribe)
  )
    return undefined;
  if (input.audio.byteLength === 0 || input.audio.byteLength > MAX_TRANSCRIBE_BYTES) {
    throw new ORPCError("BAD_REQUEST", { message: "That recording is empty or too large." });
  }
  input.signal?.throwIfAborted();
  if (activeUsers.has(actor.userId) || activeUsers.size >= 2) {
    throw new DefaultTranscriptionError("DEFAULT_TRANSCRIPTION_BUSY");
  }
  // No await between checking and reserving: concurrent requests cannot take the same slot.
  activeUsers.add(actor.userId);
  try {
    // Only this operator-owned URL gets the private-endpoint exemption. Personal
    // credentials still go through voiceProviderFor and the installation's usual policy.
    const provider = createVoiceProvider(OPENAI_COMPATIBLE_VOICE_PROVIDER_ID, {
      allowPrivateEndpoint: true,
      gateway: deps.prisma && koalaGateway(deps.prisma),
      transcriptionDestinations: [
        { provider: OPENAI_COMPATIBLE_VOICE_PROVIDER_ID, endpoint: fallback.baseUrl },
      ],
    });
    return await provider.transcribe!(
      {
        ...input,
        mimeType: input.mimeType || "audio/webm",
        apiKey: serializeOpenAiCompatibleVoiceSecret(
          { baseUrl: fallback.baseUrl, sttModel: fallback.model },
          undefined,
          { allowPrivate: true },
        ),
      },
      voiceContext(actor, input.signal),
    );
  } catch (error) {
    if (input.signal?.aborted) throw error;
    const status =
      error && typeof error === "object" && "status" in error && typeof error.status === "number"
        ? error.status
        : undefined;
    getLogger().warn("default transcription failed", {
      reason: error instanceof Error ? error.name : "unknown",
      status,
    });
    throw new DefaultTranscriptionError("DEFAULT_TRANSCRIPTION_UNAVAILABLE");
  } finally {
    activeUsers.delete(actor.userId);
  }
}
