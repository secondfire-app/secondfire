import type { Actor, RpcInput } from "@secondfire/contracts";
import { ClientError } from "@secondfire/core";
import {
  findDefaultVoiceCredential,
  findVoicePreference, // SECONDFIRE: local-voice
  lockSpaceSettings,
  newestVoiceCredentialOrder,
  Prisma,
  selectVoicePreference,
  voicePreferenceTarget,
  withTransactionRetry,
} from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { endingSpeech, savedSpeechModel } from "./secondfire-read-aloud.js"; // SECONDFIRE: local-voice
import type { VoiceDeps } from "./voice.js";
import { includedVoice, toVoiceStatus, voiceCredentialServer } from "./voice.js";

export async function selectVoice(
  deps: VoiceDeps,
  actor: Actor,
  input: RpcInput<"voice/setVoice">,
) {
  const allowance = input.scope === "account" ? includedVoice(deps, actor, input.scope) : undefined;
  const included =
    "useIncluded" in input
      ? await allowance
      : await bestEffort("check included voice allowance", allowance);
  if ("useIncluded" in input && !included?.synthesize) {
    throw new ClientError("BAD_REQUEST", "Included voice is unavailable.");
  }
  const selected = await withTransactionRetry(() =>
    deps.prisma.$transaction(
      async (tx) => {
        await lockSpaceSettings(tx, actor);
        if ("useIncluded" in input) {
          await tx.userVoicePreference.updateMany({
            where: { userId: actor.userId, isDefault: true },
            data: { isDefault: false },
          });
          return null;
        }
        const target = await voicePreferenceTarget(tx, actor, input.scope);
        const found = input.provider
          ? await tx.userVoiceCredential.findFirst({
              where: { userId: actor.userId, provider: input.provider },
              orderBy: newestVoiceCredentialOrder,
            })
          : await findDefaultVoiceCredential(tx, actor, target.scope);
        if (!found) {
          throw new ClientError("BAD_REQUEST", "Connect a voice provider first.");
        }
        // Picking a voice also makes its provider the one speak/transcribe use.
        // SECONDFIRE: local-voice
        const server = await voiceCredentialServer(
          { prisma: tx, secrets: deps.secrets },
          actor,
          found,
        );
        const previous = endingSpeech(found.provider, server)
          ? await findVoicePreference(tx, target, found.id)
          : null;
        const speech = savedSpeechModel(
          found.provider,
          server,
          previous,
          undefined,
          previous?.voiceId !== input.voiceId,
        ); // SECONDFIRE: local-voice
        const saved = await selectVoicePreference(tx, target, found.id, input.voiceId, speech);
        return {
          provider: found.provider,
          transcriptionEnabled: found.transcriptionEnabled,
          voiceId: input.voiceId,
          realtimeModel: saved.realtimeModel,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
  return toVoiceStatus(selected, included);
}
