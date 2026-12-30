import type { LiveVoiceClientMessage } from "@secondfire/contracts/voice-live";

/**
 * Tells the server which of its numbered sound this device played to the end, and nothing it only
 * received. It says so when the player has nothing left, and before whatever ends playback.
 */
export function playedSound(
  send: (message: Extract<LiveVoiceClientMessage, { type: "played" }>) => void,
) {
  /** Handed to the player, oldest first. */
  let waiting: number[] = [];
  /** Played with nothing left out in between. */
  let run: { from: number; to: number } | undefined;
  let told = true;
  const tell = () => {
    if (run && !told) send({ type: "played", ...run });
    told = true;
  };
  return {
    /** The player takes this chunk; sound without a number needs no report. */
    queued(seq?: number) {
      if (seq !== undefined) waiting.push(seq);
    },
    /** This chunk was played to its end. A chunk that was dropped meanwhile does not count. */
    played(seq?: number) {
      if (seq === undefined || !waiting.includes(seq)) return;
      if (waiting[0] !== seq) {
        tell();
        run = undefined;
      }
      waiting = waiting.filter((other) => other > seq);
      run = { from: run?.from ?? seq, to: seq };
      told = false;
      if (!waiting.length) tell();
    },
    /** The player drops what it has left, or did not take a chunk. */
    cut() {
      tell();
      run = undefined;
      waiting = [];
    },
    /** The connection is back; the last report may have been lost with the old one. */
    again() {
      told = false;
      tell();
    },
  };
}
