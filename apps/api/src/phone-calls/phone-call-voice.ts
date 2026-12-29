import type { RealtimeVoiceSession, RealtimeVoiceSessionRequest } from "@secondfire/adapter-kit";
import type { PhoneCallOwner } from "@secondfire/adapters";
import { phoneModelError, voiceCatalogEntry } from "@secondfire/adapters"; // SECONDFIRE: phone-model
import { runAsTenant } from "@secondfire/db";
// SECONDFIRE: local-voice
import { assertPilotThreadExportAllowed } from "@secondfire/secondfire/data-levels";
import type { VoiceDeps } from "../calls/voice.js";
import {
  loadDefaultVoiceCredential,
  voiceContext,
  voiceProviderFor,
  withVoiceConnection,
} from "../calls/voice.js";

/** Opens the call agent's live session on the owner's own voice connection, never the deployment's. */
export async function openPhoneCallRealtime(
  deps: VoiceDeps,
  owner: PhoneCallOwner,
  request: Omit<RealtimeVoiceSessionRequest, "apiKey">,
): Promise<RealtimeVoiceSession> {
  const actor = { userId: owner.userId, spaceId: owner.spaceId };
  return runAsTenant(actor, async () => {
    // SECONDFIRE: local-voice
    await assertPilotThreadExportAllowed(deps.prisma, actor, owner.threadId);
    // SECONDFIRE: phone-agent-voices
    // The connection was chosen and checked before dialing. What Settings says now is for later calls.
    const { phoneAgent } = request;
    if (phoneAgent) {
      const voice = await voiceProviderFor(deps, phoneAgent.provider);
      return voice.openRealtimeSession!(
        { ...request, apiKey: phoneAgent.apiKey },
        voiceContext(actor, request.signal),
      );
    } // SECONDFIRE: phone-agent-voices
    const loaded = await loadDefaultVoiceCredential(deps, actor, undefined, request.signal);
    // SECONDFIRE: phone-model
    const error = await phoneModelError(
      deps.prisma,
      actor.userId,
      loaded && !loaded.deployment ? loaded.cred : null,
    );
    if (error) throw error;
    if (!loaded || loaded.deployment) throw new Error("No voice connection of the user's own");
    const { provider: providerId } = loaded.cred;
    if (voiceCatalogEntry(providerId)?.realtimeOnly) {
      throw new Error("The voice provider only supports calls in the app");
    }
    const provider = await voiceProviderFor(deps, providerId);
    if (!provider.openRealtimeSession) throw new Error("The voice provider has no live sessions");
    return withVoiceConnection(providerId, loaded.linked, () =>
      provider.openRealtimeSession!(
        {
          ...request,
          model: loaded.cred.realtimeModel || undefined, // SECONDFIRE: phone-model
          apiKey: loaded.apiKey,
          voiceId: request.voiceId ?? loaded.cred.voiceId,
        },
        voiceContext(actor, request.signal),
      ),
    );
  });
}
