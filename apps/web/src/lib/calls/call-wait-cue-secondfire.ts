import { callLines, createWaitCue, spokenMemory, voiceNeedsNoConsent } from "@secondfire/core";
import { getActiveUiLocale } from "../locale/i18n.js";
import { createSpaceRpc } from "../query/rpc.js";
import { turnTiming } from "./call-turn-timing-secondfire.js";
import { recognitionLanguage } from "./dictation.js";
import type { SpeakOptions } from "./tts.js";
import { speaker } from "./tts.js";

/** The spoken wait of a call by turns, in the voice of the bot it is about. */
export const waitCue = createWaitCue<SpeakOptions>({
  // The web call has no waiting sound to pause.
  sound: { start() {}, stop() {} },
  say: async (question, signal, onAudible) => {
    if (!(await speaksUnasked(question, signal))) return;
    const line = callLines(recognitionLanguage(), getActiveUiLocale()).wait;
    await speaker.aside(line, question, signal, () => {
      spokenMemory.remember(line);
      turnTiming.cue();
      onAudible();
    });
  },
});
// Speech started by the call or by its end finds the line, waits for it or cuts it off.
speaker.line = waitCue;

/** The line is not worth a question about sharing voice data: the reply asks it if needed. */
async function speaksUnasked({ deviceVoice, spaceId = null }: SpeakOptions, signal: AbortSignal) {
  if (deviceVoice) return true;
  const client = createSpaceRpc(spaceId);
  return voiceNeedsNoConsent(await client.aiConsent.status({ uses: ["voice"] }, { signal }));
}
