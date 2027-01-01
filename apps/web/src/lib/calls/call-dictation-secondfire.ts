import { t } from "@lingui/core/macro";
import {
  localDictationLanguageDownloadable,
  localDictationLanguageDownloading,
  localDictationUnavailable,
  needsLocalVoice,
} from "@secondfire/secondfire-brand/voice";
import { toast } from "@secondfire/ui-web";
import type { RpcClient } from "../query/rpc.js";
import { errorText } from "../query/user-error.js";
import type { StartCallOptions } from "./call-state.js";
import type { LocalDictationOptions } from "./dictation-secondfire.js";
import {
  choseOnDeviceDictation,
  confirmRealtimeMicrophone,
  offlineRecognitionProblem,
  onDeviceDictationStopped,
} from "./dictation-secondfire.js";

export function callDictationOptions(
  client: RpcClient,
  threadId: string | undefined,
  botId: string,
  signal?: AbortSignal,
): LocalDictationOptions {
  return {
    threadId,
    ...((import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT) && {
      localOnly: () => needsLocalVoice(() => client.threads.get({ botId }, { signal }), threadId),
    }),
  };
}

export function prepareCallInput(
  language: () => string,
  answered: StartCallOptions["answered"],
): boolean | undefined {
  try {
    if (!choseOnDeviceDictation()) return false;
    const problem = offlineRecognitionProblem(language());
    if (problem) throw new Error(problem);
    return true;
  } catch (error) {
    toast.error(errorText(error, t`Microphone failed`));
    answered?.settle?.(false);
  }
}

/** An unknown chat level cannot offer the live microphone. */
export function chooseCallAudio(
  call: StartCallOptions,
  client: RpcClient,
  offline: boolean,
  signal: AbortSignal,
  start: (realtime: boolean | null) => void,
): void {
  if (!call.realtime || !offline) {
    start(Boolean(call.realtime));
    return;
  }
  const check = callDictationOptions(client, call.threadId, call.botId, signal).localOnly;
  const ready = (localOnly = false) => {
    if (signal.aborted) return;
    if (localOnly) return start(false);
    start(confirmRealtimeMicrophone() ? true : null);
  };
  if (check) void check().then(ready);
  else ready();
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
