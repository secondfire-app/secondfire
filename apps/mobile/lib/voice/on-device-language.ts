import { supportedSpeechTag } from "@secondfire/core";
import type { DictationGiveUp, SpeechRecognizer } from "./dictation";
import { dictationPlatform } from "./dictation-platform-secondfire";

type OnDeviceRecognitionStatus = "ready" | "missing-language" | "unsupported";

export type LocalDictationOptions = {
  localOnly?: boolean;
  beforeLocalStart?: () => Promise<boolean>;
  onLocalUnavailable?: () => void;
  onLocalError?: (message: string) => void;
  offline?: boolean;
};

export type DictationOptions = LocalDictationOptions & {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onGiveUp?: (reason: DictationGiveUp) => void;
  /** The microphone's loudness from 0 (silence) to 1, a few times a second. */
  onLevel?: (level: number) => void;
  signal?: AbortSignal;
  lang?: string;
  endpointMs?: number;
  call?: boolean;
};

export type OnDeviceRecognizer = {
  supportsOnDeviceRecognition?(): boolean;
  supportsRequiredOnDeviceRecognition?(lang: string): boolean;
  /** Local adapters prove the same language the listener will start. */
  proveLocalLanguage?(lang: string): Promise<string | undefined>;
  getPermissionsAsync?(): Promise<{ granted: boolean }>;
  getSupportedLocales(options: Record<string, never>): Promise<{
    locales: string[];
    installedLocales?: string[];
  }>;
};

export async function localRecognitionStatusFor(
  load: (lang?: string) => Promise<SpeechRecognizer>,
  supportedLocales: (recognizer: SpeechRecognizer) => Promise<string[]>,
  preferredLang = "en-US",
): Promise<OnDeviceRecognitionStatus> {
  try {
    const recognizer = await load(preferredLang);
    if (!recognizer.isRecognitionAvailable()) return "unsupported";
    const lang = supportedSpeechTag(preferredLang || "en-US", await supportedLocales(recognizer));
    return await onDeviceRecognitionStatus(recognizer, lang);
  } catch {
    return "unsupported";
  }
}

export async function prepareLocalRecognition(
  recognizer: SpeechRecognizer,
  lang: string,
  current: () => boolean,
  opts: LocalDictationOptions & { onGiveUp?: (reason: "permission") => void },
) {
  const localLang = await onDeviceLanguage(recognizer, lang);
  if (!current()) return;
  if (!localLang) {
    opts.onLocalUnavailable?.();
    return;
  }
  let permission = await recognizer.getPermissionsAsync?.();
  if (!current()) return;
  if (!permission?.granted) permission = await recognizer.requestPermissionsAsync();
  if (!current()) return;
  if (!permission.granted) {
    opts.onGiveUp?.("permission");
    return;
  }
  if (opts.beforeLocalStart && !(await opts.beforeLocalStart())) return;
  return localLang;
}

async function onDeviceRecognitionStatus(
  recognizer: SpeechRecognizer,
  lang: string,
): Promise<OnDeviceRecognitionStatus> {
  try {
    // SECONDFIRE: local-voice
    if (recognizer.proveLocalLanguage) {
      return (await recognizer.proveLocalLanguage(lang)) ? "ready" : "unsupported";
    }
    if (dictationPlatform().OS === "ios") {
      return recognizer.supportsRequiredOnDeviceRecognition?.(lang) ? "ready" : "unsupported";
    }
    // The pinned Expo library creates a dedicated recognizer starting at Android 13.
    if (dictationPlatform().OS !== "android" || !(Number(dictationPlatform().Version) >= 33)) {
      return "unsupported";
    }
    if (!recognizer.supportsOnDeviceRecognition?.()) return "unsupported";
    const { installedLocales = [] } = await recognizer.getSupportedLocales({});
    const installed = supportedSpeechTag(lang, installedLocales);
    return installedLocales.includes(installed) ? "ready" : "missing-language";
  } catch {
    return "unsupported";
  }
}

async function onDeviceLanguage(recognizer: SpeechRecognizer, lang: string) {
  try {
    // SECONDFIRE: local-voice
    if (recognizer.proveLocalLanguage) return await recognizer.proveLocalLanguage(lang);
    if (dictationPlatform().OS === "ios")
      return recognizer.supportsRequiredOnDeviceRecognition?.(lang) ? lang : undefined;
    // The pinned Expo library creates a dedicated recognizer starting at Android 13.
    if (dictationPlatform().OS !== "android" || !(Number(dictationPlatform().Version) >= 33))
      return;
    if (!recognizer.supportsOnDeviceRecognition?.()) return;
    const { installedLocales = [] } = await recognizer.getSupportedLocales({});
    const installed = supportedSpeechTag(lang, installedLocales);
    return installedLocales.includes(installed) ? installed : undefined;
  } catch {
    return undefined;
  }
}
