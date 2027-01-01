import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { recognitionLocaleTag, resolveTinyAsrTarget } from "@secondfire/core";
import {
  dictationPreferenceUnavailable,
  offlineDownloadFailed,
  offlineLanguageUnavailable,
  offlineRecognitionUnavailable,
  realtimeMicrophoneConsent,
  startRealtimeCall,
} from "@secondfire/i18n/secondfire-offline-dictation";
import { Alert } from "react-native";
import { deviceLanguage, getActiveUiLocale } from "../i18n/i18n";
import { readTinyAsrEnabled } from "./tinyasr-preference";
import { getTinyAsrRecognizer } from "./tinyasr-recognizer";

export async function readOfflineDictation(): Promise<boolean> {
  try {
    return await readTinyAsrEnabled();
  } catch {
    throw new Error(i18n._(dictationPreferenceUnavailable));
  }
}

/** Pins the supported input language for every turn, including automatic-language calls. */
export async function offlineCallLanguage(selected: boolean): Promise<string | undefined> {
  if (!selected) return;
  const recognizer = getTinyAsrRecognizer();
  if (!recognizer.isRecognitionAvailable()) throw new Error(i18n._(offlineRecognitionUnavailable));
  const lang = recognitionLocaleTag(getActiveUiLocale(), await deviceLanguage());
  if (!resolveTinyAsrTarget(lang)) throw new Error(i18n._(offlineLanguageUnavailable));
  if (!(await recognizer.requestPermissionsAsync()).granted)
    throw new Error(t`Allow microphone access in your device or browser settings.`);
  return lang;
}

export function offlineDictationError(code: string): string {
  if (code === "language-not-supported") return i18n._(offlineLanguageUnavailable);
  if (code === "model-download") return i18n._(offlineDownloadFailed);
  return i18n._(offlineRecognitionUnavailable);
}

export function confirmRealtimeMicrophone(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      i18n._(startRealtimeCall),
      i18n._(realtimeMicrophoneConsent),
      [
        { text: t`Cancel`, style: "cancel", onPress: () => resolve(false) },
        { text: i18n._(startRealtimeCall), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
