import {
  localDictationLanguageDownloadable,
  localDictationLanguageDownloading,
  localDictationUnavailable,
} from "@secondfire/secondfire-brand/voice";
import { desktopBridge } from "../platform/desktop.js";
import { DesktopSpeechRecognition } from "./desktop-speech.js";
import type { DictationMode } from "./dictation.js";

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
    const recognition = await localSpeechRecognition(recognizer(), language());
    return recognition ?? localDictationUnavailable;
  };
}

async function localSpeechRecognition<Recognition extends LocalRecognition>(
  Ctor: LocalRecognitionConstructor<Recognition> | undefined,
  lang: string,
) {
  if (!Ctor) return;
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

export function localRecognitionError(local: boolean, code?: string) {
  return local && code !== "not-allowed" ? localDictationUnavailable : undefined;
}
