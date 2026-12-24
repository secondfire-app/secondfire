/** An answer this quick needs no "one moment" before it. The live voice waits as long. */
export const CALL_CUE_AFTER_MS = 1_500;

type WaitCueVoice<Question> = {
  /**
   * Says the line for one question. Calls `onAudible` when it starts to be heard, settles when it ends, and stops
   * at once when `signal` aborts.
   */
  say(question: Question, signal: AbortSignal, onAudible: () => void): Promise<unknown>;
  /** The soft sound of a wait, which pauses while the line is heard. */
  sound: { start(): void; stop(): void };
};

/**
 * The spoken sign that a call by turns is working: one short line, once per question, only when
 * the bot is still silent after CALL_CUE_AFTER_MS. The reply always wins: a line not heard yet
 * is dropped, and one already heard ends before the reply starts, so they never overlap.
 */
export function createWaitCue<Question>(voice: WaitCueVoice<Question>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saying: { stop: AbortController; audible: boolean; ended: Promise<void> } | undefined;
  let waiting = false;

  const abort = () => {
    clearTimeout(timer);
    saying?.stop.abort();
    saying = undefined;
  };
  const drop = () => {
    clearTimeout(timer);
    if (!saying?.audible) abort();
  };
  const start = (question: Question) => {
    const mine = { stop: new AbortController(), audible: false, ended: Promise.resolve() };
    saying = mine;
    const onAudible = () => {
      if (saying !== mine || mine.audible) return;
      mine.audible = true;
      if (waiting) voice.sound.stop();
    };
    const spoken = voice.say(question, mine.stop.signal, onAudible);
    mine.ended = spoken
      // The wait goes on without the line: the reply reports what is wrong with the voice.
      .catch(() => undefined)
      .then(() => {
        if (saying !== mine) return;
        saying = undefined;
        if (mine.audible && waiting) voice.sound.start();
      });
  };

  return {
    /** The caller's question is on its way. */
    ask(question: Question): void {
      abort();
      timer = setTimeout(() => start(question), CALL_CUE_AFTER_MS);
    },
    /** Nobody needs to be told to wait, for example when the bot waits for the caller. */
    drop,
    /** Whether the call waits for the bot, with its waiting sound. */
    waiting(on: boolean): void {
      waiting = on;
      if (!on) {
        drop();
        voice.sound.stop();
      } else if (!saying?.audible) voice.sound.start();
    },
    /** The microphone opens or the call ends: nothing may still be heard. */
    stop: abort,
    /**
     * Call before saying anything else. Returns nothing when it can be said now; otherwise
     * settles when the line ends, with false if the call moved on and nothing should be said.
     */
    beforeSpeech(): Promise<boolean> | undefined {
      drop();
      const line = saying;
      return line?.ended.then(() => !line.stop.signal.aborted);
    },
  };
}
