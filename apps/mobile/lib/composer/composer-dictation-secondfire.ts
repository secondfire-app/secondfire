import {
  localDictationPermissionDenied,
  localDictationUnavailable,
  needsLocalVoice,
} from "@secondfire/secondfire-brand/voice";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import type { DictationGiveUp } from "../voice/dictation";
import type { LocalDictationOptions } from "../voice/on-device-language";

export type ComposerVoiceThread = {
  threadId?: string;
  target?: { botId: string } | { groupId: string };
};

export function composerNeedsLocalDictation(
  { threadId, target }: ComposerVoiceThread,
  signal: AbortSignal,
) {
  return !target || needsLocalVoice(() => rpc("threads/get", target, { signal }), threadId);
}

export async function recordingThreadId(
  { threadId, target }: ComposerVoiceThread,
  threadRequired: boolean | undefined,
  requestContext: ApiRequestContext,
  signal: AbortSignal,
) {
  return (
    threadId ??
    (target && threadRequired
      ? (await rpc("threads/get", target, { requestContext, signal })).threadId
      : undefined)
  );
}

export function localComposerDictationOptions(
  localOnly: boolean,
  beforeLocalStart: () => Promise<boolean>,
  report: (message: string) => void,
): LocalDictationOptions {
  return localOnly
    ? { localOnly, beforeLocalStart, onLocalUnavailable: () => report(localDictationUnavailable) }
    : {};
}

export function localComposerDictationError(localOnly: boolean, reason: DictationGiveUp) {
  if (reason === "permission") return localDictationPermissionDenied;
  if (localOnly && reason === "failed") return localDictationUnavailable;
}
