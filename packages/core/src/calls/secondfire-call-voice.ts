import type { AiConsentStatus } from "@rakazo/contracts";
import { AiConsentBlocked } from "../account/ai-consent.js";
import { requestDeadline } from "../primitives/async.js";
import { isRetryableError } from "../primitives/retry-policy.js";
import { toUtterances } from "./speech-text.js";

/** The longest a caller waits for one clip, second attempt included, before the device says it. */
export const CALL_CLIP_LIMIT_MS = 10_000;

/**
 * Renders the clips of one speech in a call. A failed clip would leave the caller in silence, so
 * it is asked for once more and then said with the device's own voice, which stays for the rest
 * of the speech. `device` gives that voice's clip, or nothing when the device has none.
 */
export function createCallClips<Device>(
  device: (utterance: string) => Device | undefined | Promise<Device | undefined>,
) {
  let failed = false;
  return async <Clip>(
    utterance: string,
    render: (signal: AbortSignal) => Promise<Clip>,
    signal: AbortSignal,
  ): Promise<Clip | Device> => {
    const limit = requestDeadline(CALL_CLIP_LIMIT_MS, "Voice request timed out.", signal);
    try {
      const own = failed ? await device(utterance) : undefined;
      if (own !== undefined) return own;
      return await render(limit.signal).catch((error: unknown) => {
        if (limit.signal.aborted || !isRetryableError(error)) throw error;
        return render(limit.signal);
      });
    } catch (error) {
      if (signal.aborted) throw error;
      const own = await device(utterance);
      if (own === undefined) throw error;
      failed = true;
      return own;
    } finally {
      limit.dispose();
    }
  };
}

/**
 * What a call says when the server could not prepare the text: the same words, split here. The
 * clips then find their own voice. A refusal, such as voice data nobody agreed to share, stands.
 */
export function unpreparedCallSpeech(text: string, error: unknown) {
  if (error instanceof AiConsentBlocked || !isRetryableError(error)) throw error;
  return { ready: true, utterances: toUtterances(text) };
}

/** Every service that would hear this voice has the person's answer already. */
export function voiceNeedsNoConsent(status: Pick<AiConsentStatus, "recipients">): boolean {
  return status.recipients.every(
    ({ use, allowed, optional, declined }) =>
      use !== "voice" || allowed || Boolean(optional && declined),
  );
}
