import type { AiConsentStatus } from "@secondfire/contracts";
import { AiConsentBlocked } from "../account/ai-consent.js";
import { requestDeadline } from "../primitives/async.js";
import { errorStatus, isRetryableError } from "../primitives/retry-policy.js";
import { isConnectionFailure } from "../primitives/user-error.js";
import { toUtterances } from "./speech-text.js";
import type { VoiceErrorBody } from "./voice-response.js";

/** The longest a caller waits for one clip before the device says it. */
export const CALL_CLIP_LIMIT_MS = 10_000;

/** The server's word that a failed speech request never reached a paid service. */
export const VOICE_NOT_SENT = "VOICE_NOT_SENT";

/** A failed voice response as an error that keeps what the server said about it. */
export function voiceRequestError(
  message: string,
  { status }: Pick<Response, "status">,
  { code }: VoiceErrorBody,
) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Voices one speech of a call. A failed clip would leave the caller in silence, so the device
 * says it, and everything after it in the same speech. The same words are asked of the server
 * twice only when it declares the first request never left it: otherwise it may have been paid
 * for. A refusal, such as spent credit or voice data nobody agreed to share, is never covered.
 * `device` gives the device's clip, or nothing when it has no voice.
 */
export function createCallClips<Device>(
  device: (utterance: string) => Device | undefined | Promise<Device | undefined>,
) {
  let failure: { error: unknown } | undefined;
  const onDevice = async (utterance: string, error: unknown) => {
    const own = await device(utterance);
    if (own === undefined) throw error;
    return own;
  };

  return {
    /** The server could not prepare the text: the same words, split here, stay on the device. */
    unprepared(text: string, error: unknown): string[] {
      if (isRefusal(error)) throw error;
      failure = { error };
      return toUtterances(text);
    },
    async render<Clip>(
      utterance: string,
      request: (signal: AbortSignal) => Promise<Clip>,
      signal: AbortSignal,
    ): Promise<Clip | Device> {
      if (failure) return onDevice(utterance, failure.error);
      const limit = requestDeadline(CALL_CLIP_LIMIT_MS, "Voice request timed out.", signal);
      try {
        return await request(limit.signal).catch((error: unknown) => {
          if (limit.signal.aborted || !neverSent(error)) throw error;
          return request(limit.signal);
        });
      } catch (error) {
        if (signal.aborted || isRefusal(error)) throw error;
        failure = { error };
        return onDevice(utterance, error);
      } finally {
        limit.dispose();
      }
    },
  };
}

function neverSent(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === VOICE_NOT_SENT;
}

/** The server's or the person's answer, as opposed to a failure to get one. */
function isRefusal(error: unknown): boolean {
  if (!(error instanceof AiConsentBlocked)) return !isRetryableError(error);
  return !isConnectionFailure(error.cause) && (errorStatus(error.cause) ?? 0) < 500;
}

/** Every service that would hear this voice has the person's answer already. */
export function voiceNeedsNoConsent(status: Pick<AiConsentStatus, "recipients">): boolean {
  return status.recipients.every(
    ({ use, allowed, optional, declined }) =>
      use !== "voice" || allowed || Boolean(optional && declined),
  );
}
