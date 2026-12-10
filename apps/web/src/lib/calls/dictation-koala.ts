import {
  localDictationLanguageDownloadable,
  localDictationLanguageDownloading,
  localDictationUnavailable,
} from "@rakazo/koala-brand/voice";
import { desktopBridge } from "../platform/desktop.js";
import { DesktopSpeechRecognition } from "./desktop-speech.js";

export type LocalDictationOptions = {
  threadId?: string;
  localOnly?: () => Promise<boolean>;
};

export type LocalRecognitionConstructor<Recognition> = {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};

type LocalRecognition = { lang: string; processLocally?: boolean };

export async function tryLocalDictation<Recognition extends LocalRecognition>(
  localOnly: () => Promise<boolean>,
  current: () => boolean,
  recognizer: () => LocalRecognitionConstructor<Recognition> | undefined,
  language: () => string,
): Promise<Recognition | string | null | false> {
  const required = await localOnly();
  if (!current()) return null;
  if (!required) return false;
  const recognition = await localSpeechRecognition(recognizer(), language());
  return recognition ?? localDictationUnavailable;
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
