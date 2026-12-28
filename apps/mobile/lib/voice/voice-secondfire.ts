import type { SettingsScope } from "@secondfire/contracts";
import type { SpeechFeed, SpeechFeedVoice } from "@secondfire/core";
import { createCallClips, createSpeechFeed } from "@secondfire/core";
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

/** Voices one speech's clips. In a call the phone says what the server cannot. */
export function speechClips(
  { callId }: CallSpeech,
  render: (utterance: string, signal: AbortSignal) => Promise<Uint8Array>,
) {
  const clips = callId ? createCallClips((utterance) => utterance) : undefined;
  return {
    render: (utterance: string, signal: AbortSignal): Promise<string | Uint8Array> =>
      clips
        ? clips.render(utterance, (limit) => render(utterance, limit), signal)
        : render(utterance, signal),
    unprepared: (text: string, signal: AbortSignal) => (error: unknown) => {
      if (!clips || signal.aborted) throw error;
      return { ready: true, utterances: clips.unprepared(text, error) };
    },
  };
}

/**
 * A feed that tells each queued text when its own audio starts, so a reply that joins the line before it is
 * not timed by that line. `expect` comes before each push, `started` with every audio start.
 */
export function speechStarts() {
  const texts: { clips?: number; spoken?: string; onStart?: (spoken: string) => void }[] = [];
  let next: ((spoken: string) => void) | undefined;
  return {
    expect(onStart: ((spoken: string) => void) | undefined) {
      next = onStart;
    },
    started() {
      const [text] = texts;
      if (text?.spoken) text.onStart?.(text.spoken);
      if (text) text.onStart = undefined;
    },
    feed: <Clip>(voice: SpeechFeedVoice<Clip>): SpeechFeed =>
      createSpeechFeed({
        ...voice,
        async prepare(...text) {
          const entry: (typeof texts)[number] = { onStart: next };
          texts.push(entry);
          const utterances = await voice.prepare(...text);
          entry.clips = utterances.length;
          // A hosted summary has no character offset in the saved answer.
          entry.spoken = utterances.join(" ");
          return utterances;
        },
        async play(...clip) {
          while (texts[0]?.clips === 0) texts.shift();
          await voice.play(...clip);
          if (texts[0]?.clips) texts[0].clips -= 1;
        },
      }),
  };
}
