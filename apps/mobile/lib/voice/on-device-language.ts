import { supportedSpeechTag } from "@rakazo/core";
import { Platform } from "react-native";
import type { SpeechRecognizer } from "./dictation";

export async function onDeviceLanguage(recognizer: SpeechRecognizer, lang: string) {
  try {
    if (Platform.OS === "ios")
      return recognizer.supportsRequiredOnDeviceRecognition?.(lang) ? lang : undefined;
    // The pinned Expo library creates a dedicated recognizer starting at Android 13.
    if (Platform.OS !== "android" || !(Number(Platform.Version) >= 33)) return;
    if (!recognizer.supportsOnDeviceRecognition?.()) return;
    const { installedLocales = [] } = await recognizer.getSupportedLocales({});
    const installed = supportedSpeechTag(lang, installedLocales);
    return installedLocales.includes(installed) ? installed : undefined;
  } catch {
    return undefined;
  }
}
