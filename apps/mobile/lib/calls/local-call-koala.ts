import { recognitionLocaleTag } from "@rakazo/core";
import {
  localCallLanguageMissing,
  localCallRecognitionUnavailable,
  localReadAloudUnavailable,
} from "@rakazo/koala-brand/voice";

export type LocalCallThread = { localOnly: boolean; threadId?: string };

/**
 * Classifies a bot call thread in the Koala pilot before any voice-provider check.
 * Missing, mismatched or failed classification fails closed to on-device only.
 */
export async function resolveLocalCallThread(
  load: () => Promise<{ threadId: string; voiceLocalOnly?: boolean }>,
  expectedThreadId?: string,
): Promise<LocalCallThread> {
  try {
    const thread = await load();
    const localOnly =
      thread.voiceLocalOnly !== false ||
      (expectedThreadId !== undefined && thread.threadId !== expectedThreadId);
    return { localOnly, threadId: thread.threadId };
  } catch {
    return { localOnly: true, threadId: expectedThreadId };
  }
}

/** Returns a clear local-only reason when the phone cannot handle a Restricted call, or null. */
export async function localCallUnavailableReason(): Promise<string | null> {
  const [{ deviceLanguage, getActiveUiLocale }, { localRecognitionStatus }, { deviceVoices }] =
    await Promise.all([
      import("../i18n/i18n"),
      import("../voice/dictation"),
      import("../voice/bot-voices"),
    ]);
  const lang = recognitionLocaleTag(getActiveUiLocale(), await deviceLanguage());
  const status = await localRecognitionStatus(lang);
  if (status === "missing-language") return localCallLanguageMissing;
  if (status !== "ready") return localCallRecognitionUnavailable;
  try {
    if ((await deviceVoices()).length === 0) return localReadAloudUnavailable;
  } catch {
    return localReadAloudUnavailable;
  }
  return null;
}
