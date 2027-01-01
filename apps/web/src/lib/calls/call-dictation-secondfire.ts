import {
  localDictationLanguageDownloadable,
  localDictationLanguageDownloading,
  localDictationUnavailable,
  needsLocalVoice,
} from "@secondfire/secondfire-brand/voice";
import { rpc } from "../query/rpc.js";
import type { LocalDictationOptions } from "./dictation-secondfire.js";
import { onDeviceDictationStopped } from "./dictation-secondfire.js";

export function callDictationOptions(
  threadId: string | undefined,
  botId: string,
  signal?: AbortSignal,
): LocalDictationOptions {
  return {
    threadId,
    ...((import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT) && {
      localOnly: () => needsLocalVoice(() => rpc.threads.get({ botId }, { signal }), threadId),
    }),
  };
}

export function localDictationBlocksMic(error: string) {
  return (
    error === onDeviceDictationStopped("start") ||
    error === onDeviceDictationStopped("download") ||
    error === onDeviceDictationStopped("language") ||
    error === localDictationUnavailable ||
    error === localDictationLanguageDownloadable ||
    error === localDictationLanguageDownloading
  );
}
