import {
  callLines,
  createWaitCue,
  isRunWaitingOnUser,
  recognitionLocaleTag,
  spokenMemory,
  voiceNeedsNoConsent,
} from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { rpc } from "../api/api";
import type { MobileSnapshot } from "../api/mobile-types";
import { deviceLanguage, getActiveUiLocale } from "../i18n/i18n";
import { queueSpeech, stopSpeaking } from "../voice/voice";
import { usesMobileDeviceVoice } from "../voice/voice-secondfire";
import { startWaitSound, stopWaitSound } from "./call-sounds";
import type { Playback } from "./turn-interruption-secondfire";

type Speech = NonNullable<Parameters<typeof queueSpeech>[1]>;

/** The spoken wait of a call by turns, in the voice of the bot it is about. */
export function callWaitCue(
  speech: (botId: string) => Speech,
  onHeard: () => void,
  playback?: Playback,
) {
  let waitedOnUser = false;
  const cue = createWaitCue<string>({
    sound: {
      start: () => void bestEffort("start call wait sound", startWaitSound()),
      stop: () => stopWaitSound(),
    },
    say: async (botId, signal, onAudible) => {
      const options = speech(botId);
      if (!(await speaksUnasked(options, signal))) return;
      const locale = getActiveUiLocale();
      const line = callLines(recognitionLocaleTag(locale, await deviceLanguage()), locale).wait;
      signal.throwIfAborted();
      const stop = () => stopSpeaking(options.owner);
      signal.addEventListener("abort", stop, { once: true });
      let done: (() => void) | undefined;
      try {
        await queueSpeech(line, {
          ...options,
          onPlaybackStart: () => {
            spokenMemory.remember(line);
            onAudible();
            onHeard();
            done = playback?.(line, true);
          },
        });
      } finally {
        done?.();
        signal.removeEventListener("abort", stop);
      }
    },
  });
  return {
    ...cue,
    /** A bot that starts waiting for the person has nothing left to look up. */
    observed(thread: MobileSnapshot) {
      const waits = isRunWaitingOnUser(thread.run?.status);
      if (waits && !waitedOnUser) cue.drop();
      waitedOnUser = waits;
    },
  };
}

/** The line is not worth a question about sharing voice data: the reply asks it if needed. */
async function speaksUnasked(options: Speech, signal: AbortSignal): Promise<boolean> {
  if (options.deviceOnly || (await usesMobileDeviceVoice(options))) return true;
  const { requestContext } = options;
  return voiceNeedsNoConsent(
    await rpc("aiConsent/status", { uses: ["voice"] }, { requestContext, signal }),
  );
}
