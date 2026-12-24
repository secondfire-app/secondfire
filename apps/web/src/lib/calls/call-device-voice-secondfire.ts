import { localVoice } from "./device-voice.js";
import { recognitionLanguage } from "./dictation.js";

/** How long a failed clip waits for a browser that has not listed its voices yet. */
const VOICES_WAIT_MS = 1_000;

/**
 * Some browsers list their voices only a moment after the first request for them, so a call asks
 * as it starts and not at the first failure.
 */
export async function loadCallDeviceVoice(): Promise<SpeechSynthesisVoice | undefined> {
  if (typeof speechSynthesis === "undefined") return undefined;
  if (speechSynthesis.getVoices().length === 0) {
    await new Promise<void>((resolve) => {
      const listed = () => {
        clearTimeout(timer);
        speechSynthesis.removeEventListener?.("voiceschanged", listed);
        resolve();
      };
      const timer = setTimeout(listed, VOICES_WAIT_MS);
      speechSynthesis.addEventListener?.("voiceschanged", listed);
    });
  }
  return localVoice(speechSynthesis.getVoices(), recognitionLanguage());
}
