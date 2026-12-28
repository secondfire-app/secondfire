import type { VoiceTiming } from "@secondfire/contracts";
import { voiceTiming } from "./voice-timing.js";

/**
 * Times one call by turns, turn by turn, from the caller's last word to the first audio. Offsets
 * start when the turn leaves for the server, which finds the turn again by the nonce it was sent with.
 */
export function createCallTurnTiming(report: (event: VoiceTiming) => void) {
  let heardAt: number | undefined;
  let transcribingAt: number | undefined;
  let transcribeMs: number | undefined;
  let previous: ReturnType<typeof voiceTiming> | undefined;
  const since = (at: number) => Math.max(0, Math.round(performance.now() - at));

  return {
    /** The caller was speaking until `agoMs` ago. */
    heard(agoMs = 0): void {
      heardAt = performance.now() - agoMs;
    },
    transcribing(): void {
      transcribingAt = performance.now();
    },
    transcribed(): void {
      if (transcribingAt !== undefined) transcribeMs = since(transcribingAt);
      transcribingAt = undefined;
    },
    /** The call is over: the next one starts with nothing measured. */
    clear(): void {
      heardAt = undefined;
      transcribingAt = undefined;
      transcribeMs = undefined;
      previous = undefined;
    },
    /** The caller's turn leaves for the server. Its chat may be known only once it answers. */
    sent(mode: "regular" | "fallback", turn: () => VoiceTiming["turn"]) {
      previous?.finish("superseded");
      const before = {
        ...(heardAt === undefined ? {} : { heardMs: since(heardAt) }),
        ...(transcribeMs === undefined ? {} : { transcribeMs }),
      };
      heardAt = undefined;
      transcribeMs = undefined;
      previous = voiceTiming(mode, (event) => {
        const sent = turn();
        report({ ...event, ...before, ...(sent ? { turn: sent } : {}) });
      });
      return previous;
    },
  };
}

export type CallTurnTiming = ReturnType<ReturnType<typeof createCallTurnTiming>["sent"]>;
