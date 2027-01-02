import { recognitionLocaleTag } from "@secondfire/core";
import {
  localCallLanguageMissing,
  localCallRecognitionUnavailable,
  localReadAloudUnavailable,
  needsLocalVoice,
} from "@secondfire/secondfire-brand/voice";
import type { MobileSnapshot } from "../api/mobile-types";
import type { listen } from "../voice/dictation";
import type { CallDeps } from "./call-deps";

type LocalCallThread = { localOnly: boolean; threadId?: string };

export function callVoicePolicy(
  localOnly: boolean | undefined,
  threadId: () => string | undefined,
  load: (botId: string, signal: AbortSignal) => Promise<MobileSnapshot>,
) {
  const enabled =
    (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1";
  let required = localOnly === true;
  const check: CallDeps["localOnly"] = async (botId, signal) => {
    if (!required && (await needsLocalVoice(() => load(botId, signal), threadId())))
      required = true;
    return required;
  };
  return {
    ...(enabled && { localOnly: check }),
    observed(thread: MobileSnapshot) {
      if (enabled && thread.voiceLocalOnly !== false) required = true;
    },
    get required() {
      return required;
    },
  };
}

export async function listenForLocalCall(
  recognize: typeof listen,
  options: Parameters<typeof listen>[0],
): Promise<boolean> {
  let supported = true;
  await recognize({
    ...options,
    localOnly: true,
    onLocalUnavailable: () => {
      supported = false;
    },
  });
  return supported;
}

/**
 * Classifies a bot call thread in the Secondfire pilot before any voice-provider check.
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
export async function localCallUnavailableReason(offlineLanguage?: string): Promise<string | null> {
  const [{ deviceLanguage, getActiveUiLocale }, { localRecognitionStatus }, { deviceVoices }] =
    await Promise.all([
      import("../i18n/i18n"),
      import("../voice/dictation"),
      import("../voice/bot-voices"),
    ]);
  const lang = recognitionLocaleTag(getActiveUiLocale(), await deviceLanguage());
  const status = offlineLanguage ? "ready" : await localRecognitionStatus(lang);
  if (status === "missing-language") return localCallLanguageMissing;
  if (status !== "ready") return localCallRecognitionUnavailable;
  try {
    if ((await deviceVoices()).length === 0) return localReadAloudUnavailable;
  } catch {
    return localReadAloudUnavailable;
  }
  return null;
}

export async function localIncomingVoice(offlineLanguage?: string) {
  const reason = await localCallUnavailableReason(offlineLanguage);
  if (reason) throw new Error(reason);
  return {
    autoLanguage: false,
    autoLanguageChoices: undefined,
    result: [
      {
        ready: true,
        transcribe: false,
        realtime: false,
        realtimeOnly: false,
        threadRequired: undefined,
      },
      true,
    ] as const,
  };
}
