import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

export const dictationPreferenceUnavailable = msg`Could not read the dictation setting. Check Voice settings and try again.`;
export const offlineRecognitionUnavailable = msg`The offline speech model could not start. Check the model in Voice settings.`;
export const offlineLanguageUnavailable = msg`The offline speech model does not support this language. Choose a supported language in Voice settings.`;
export const offlineDownloadFailed = msg`Could not download the offline speech model. Check your connection and try again.`;
export const realtimeMicrophoneConsent = msg`A live call sends microphone audio to the voice provider. Start a live call?`;
export const startRealtimeCall = msg`Start live call`;

export function offlineDictationError(code: string): string {
  if (code === "language-not-supported") return i18n._(offlineLanguageUnavailable);
  if (code === "model-download") return i18n._(offlineDownloadFailed);
  return i18n._(offlineRecognitionUnavailable);
}
