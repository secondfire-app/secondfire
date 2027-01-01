import type { MessageDescriptor } from "@lingui/core";
import { i18n } from "@lingui/core";
import { resolveTinyAsrTarget } from "@secondfire/core";
import {
  dictationPreferenceUnavailable,
  offlineDownloadFailed,
  offlineLanguageUnavailable,
  offlineRecognitionUnavailable,
  realtimeMicrophoneConsent,
} from "@secondfire/i18n/secondfire-offline-dictation";
import {
  localDictationLanguageDownloadable,
  localDictationLanguageDownloading,
  localDictationUnavailable,
} from "@secondfire/secondfire-brand/voice";
import { desktopBridge } from "../platform/desktop.js";
import { DesktopSpeechRecognition } from "./desktop-speech.js";
import type { DictationMode } from "./dictation.js";
import { defaultLocalTranscriptionEngine, localTranscriptionModel } from "./tinyasr-preference.js";
import { TinyAsrSpeechRecognition, tinyAsrSupported } from "./tinyasr-speech.js";

/** The person chose the on-device engine, even when that engine cannot start. */
export function choseOnDeviceDictation(): boolean {
  try {
    return localTranscriptionModel.getVerified() === defaultLocalTranscriptionEngine.id;
  } catch {
    throw new Error(localVoiceMessage(dictationPreferenceUnavailable));
  }
}

/** Why an on-device session stopped. A stored server consent is not one of these. */
export function onDeviceStopReason(code: string | undefined): "language" | "download" | "start" {
  if (code === "language-not-supported") return "language";
  if (code === "model-download") return "download";
  return "start";
}

/** A clear stop. Switching to the server is a new choice, not this error. */
export function onDeviceDictationStopped(reason: "language" | "download" | "start"): string {
  if (reason === "language") return localVoiceMessage(offlineLanguageUnavailable);
  if (reason === "download") return localVoiceMessage(offlineDownloadFailed);
  return localVoiceMessage(offlineRecognitionUnavailable);
}

function localVoiceMessage(descriptor: MessageDescriptor): string {
  return i18n.locale ? i18n._(descriptor) : (descriptor.message ?? "");
}

export function offlineRecognitionProblem(lang: string): string | undefined {
  if (!tinyAsrSupported()) return onDeviceDictationStopped("start");
  if (!resolveTinyAsrTarget(lang)) return onDeviceDictationStopped("language");
}

export function prepareCallDictation(realtime: boolean | undefined, language: () => string) {
  if (!choseOnDeviceDictation()) return false;
  const problem = offlineRecognitionProblem(language());
  if (problem) throw new Error(problem);
  return !realtime || window.confirm(localVoiceMessage(realtimeMicrophoneConsent))
    ? true
    : undefined;
}

export type LocalDictationOptions = {
  threadId?: string;
  localOnly?: () => Promise<boolean>;
};

export type DictationOptions = LocalDictationOptions & {
  mode: DictationMode;
  callId?: string;
  /** The Space whose voice provider transcribes; unset takes the one selected now. */
  spaceId?: string | null;
  deviceLanguage?: string;
  offlineDictation?: boolean;
  transcribe?: boolean;
  autoLanguage?: boolean;
  endpointMs?: number;
  onFinal: (text: string) => void;
};

export type LocalRecognitionConstructor<Recognition> = {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};

type LocalRecognition = { lang: string; processLocally?: boolean };

export function localDictation<Recognition extends LocalRecognition>(
  recognizer: () => LocalRecognitionConstructor<Recognition> | undefined,
  language: () => string,
) {
  return async (localOnly: () => Promise<boolean>, current: () => boolean) => {
    const required = await localOnly();
    if (!current()) return null;
    if (!required) return false;
    const lang = language();
    const selected = recognizer();
    const proven = await proveLocalRecognition(selected, lang);
    if (!current()) return null;
    if (proven) return proven;
    const fallback = await fallbackLocalRecognition(selected, lang);
    if (!current()) return null;
    return fallback ?? localDictationUnavailable;
  };
}

/** A recognizer that has proved it can hear `lang` without sending audio away. */
async function proveLocalRecognition<Recognition extends LocalRecognition>(
  Ctor: LocalRecognitionConstructor<Recognition> | undefined,
  lang: string,
): Promise<Recognition | string | undefined> {
  if (!Ctor) return;
  if (sameConstructor(Ctor, TinyAsrSpeechRecognition)) {
    if (!tinyAsrSupported() || !resolveTinyAsrTarget(lang)) return;
    const rec = new Ctor();
    rec.lang = lang;
    return rec;
  }
  try {
    const rec = new Ctor();
    if (!("processLocally" in rec)) return;
    if (rec instanceof DesktopSpeechRecognition) {
      if (!desktopBridge()?.speech?.startOnDevice) return;
    } else {
      const availability = await Ctor.available?.({ langs: [lang], processLocally: true });
      if (availability === "downloadable") return localDictationLanguageDownloadable;
      if (availability === "downloading") return localDictationLanguageDownloading;
      if (availability !== "available") return;
    }
    rec.lang = lang;
    rec.processLocally = true;
    return rec;
  } catch {
    return undefined;
  }
}

/**
 * The selected engine could not prove itself. Another engine may hear this chat only when
 * that engine is local too. A cloud recognizer is never the fallback.
 */
async function fallbackLocalRecognition<Recognition extends LocalRecognition>(
  selected: LocalRecognitionConstructor<Recognition> | undefined,
  lang: string,
): Promise<Recognition | string | undefined> {
  if (
    !sameConstructor(selected, DesktopSpeechRecognition) &&
    desktopBridge()?.speech?.startOnDevice &&
    isRecognitionConstructor<Recognition>(DesktopSpeechRecognition)
  ) {
    const desktop = await proveLocalRecognition(DesktopSpeechRecognition, lang);
    if (desktop) return desktop;
  }
  const browser = browserSpeechCtor<Recognition>();
  if (browser && !sameConstructor(selected, browser)) return proveLocalRecognition(browser, lang);
}

function isRecognitionConstructor<Recognition extends LocalRecognition>(
  ctor: unknown,
): ctor is LocalRecognitionConstructor<Recognition> {
  return typeof ctor === "function";
}

function sameConstructor(left: object | undefined, right: object): boolean {
  return left === right;
}

function browserSpeechCtor<Recognition extends LocalRecognition>():
  | LocalRecognitionConstructor<Recognition>
  | undefined {
  if (typeof window === "undefined") return;
  const host = window as Window & {
    SpeechRecognition?: LocalRecognitionConstructor<Recognition>;
    webkitSpeechRecognition?: LocalRecognitionConstructor<Recognition>;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition;
}

export function localRecognitionError(local: boolean, code?: string) {
  return local && code !== "not-allowed" ? localDictationUnavailable : undefined;
}
