import type { VoiceTiming } from "@rakazo/contracts";
import { newClientId } from "../primitives/client-id.js";
import { voiceTiming } from "./voice-timing.js";

/**
 * Times one call by turns, turn by turn, from the caller's last word to the first audio. Offsets
 * start when the turn leaves for the server, which logs its own times under the same random key.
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
    /** The caller's turn leaves for the server, and its `key` goes with it. */
    sent(mode: "regular" | "fallback") {
      previous?.finish("superseded");
      const key = newClientId();
      const before = {
        turnKey: key,
        ...(heardAt === undefined ? {} : { heardMs: since(heardAt) }),
        ...(transcribeMs === undefined ? {} : { transcribeMs }),
      };
      heardAt = undefined;
      transcribeMs = undefined;
      const turn = { key, ...voiceTiming(mode, (event) => report({ ...event, ...before })) };
      previous = turn;
      return turn;
    },
  };
}

export type CallTurnTiming = ReturnType<ReturnType<typeof createCallTurnTiming>["sent"]>;
