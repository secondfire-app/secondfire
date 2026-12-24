import type { SettingsScope } from "@rakazo/contracts";
import { createCallClips, unpreparedCallSpeech } from "@rakazo/core";
import { getActiveUiLocale } from "../i18n/i18n";
import { loadDeviceVoiceEnabled } from "./device-voice";

export type ThreadSpeech = {
  threadId?: string;
  /** Forces on-device speech regardless of settings, for Restricted chats. */
  localOnly?: boolean;
};

export function usesMobileDeviceVoice(opts: ThreadSpeech) {
  return opts.localOnly ? Promise.resolve(true) : loadDeviceVoiceEnabled().catch(() => true);
}

export function voiceThreadContext({ threadId, localOnly }: ThreadSpeech): ThreadSpeech {
  return { threadId, localOnly };
}

export function sameVoiceThread(a: ThreadSpeech, b: ThreadSpeech) {
  return a.threadId === b.threadId && a.localOnly === b.localOnly;
}

export function voiceRequestContext(opts: ThreadSpeech & { scope?: SettingsScope }) {
  return { threadId: opts.threadId, ...(opts.scope && { locale: getActiveUiLocale() }) };
}

type CallSpeech = ThreadSpeech & { callId?: string; botId?: string; voiceId?: string };

export function speechTarget(opts: CallSpeech & { scope?: SettingsScope }) {
  const { voiceId, botId, scope, threadId } = opts;
  return { voiceId, botId, scope, threadId };
}

/** Renders one speech's clips. In a call the phone says a clip the server cannot give. */
export function speechClips(
  { callId }: CallSpeech,
  render: (utterance: string, signal: AbortSignal) => Promise<Uint8Array>,
) {
  if (!callId) return render;
  const clips = createCallClips((utterance) => utterance);
  return (utterance: string, signal: AbortSignal) =>
    clips(utterance, (limit) => render(utterance, limit), signal);
}

/** A call still says a text the server could not prepare. */
export function unpreparedSpeech(text: string, { callId }: CallSpeech, signal: AbortSignal) {
  return (error: unknown) => {
    if (!callId || signal.aborted) throw error;
    return unpreparedCallSpeech(text, error);
  };
}
