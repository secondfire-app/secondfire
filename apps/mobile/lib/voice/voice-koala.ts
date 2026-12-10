import type { SettingsScope } from "@rakazo/contracts";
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
