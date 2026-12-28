import type { VoiceTiming } from "@secondfire/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createCallTurnTiming } from "./secondfire-turn-timing.js";

let reports: VoiceTiming[];
beforeEach(() => {
  vi.useFakeTimers();
  reports = [];
});
afterEach(() => vi.useRealTimers());
const turnOf = (clientNonce: string) => ({ threadId: "thread-1", clientNonce });
const tick = (ms: number) => vi.advanceTimersByTime(ms);

it("measures one turn from the caller's last word to the first audio, naming the turn it measures", () => {
  const timing = createCallTurnTiming((event) => reports.push(event));
  timing.heard();
  tick(400);
  // The recorder notices the silence only after a while.
  timing.heard(1_200);
  timing.transcribing();
  tick(600);
  timing.transcribed();
  const turn = timing.sent("regular", () => turnOf("n1"));
  tick(1_500);
  turn.mark("cueStartMs");
  tick(2_000);
  turn.mark("replyReadyMs");
  tick(250);
  turn.mark("playbackStartMs");
  turn.finish("playing");
  turn.finish("ended");
  expect(reports).toEqual([
    {
      mode: "regular",
      outcome: "playing",
      turn: turnOf("n1"),
      heardMs: 1_800,
      transcribeMs: 600,
      cueStartMs: 1_500,
      replyReadyMs: 3_500,
      playbackStartMs: 3_750,
      elapsedMs: 3_750,
    },
  ]);
});

it("closes the measure of a turn when the caller asks again, and measures the next on its own", () => {
  const timing = createCallTurnTiming((event) => reports.push(event));
  timing.heard();
  tick(300);
  const first = timing.sent("fallback", () => turnOf("n1"));
  tick(1_000);
  const second = timing.sent("fallback", () => turnOf("n2"));
  tick(500);
  // Audio of the first answer that starts late belongs to no turn.
  first.mark("playbackStartMs");
  first.finish("playing");
  second.finish("ended");
  expect(reports).toEqual([
    { mode: "fallback", outcome: "superseded", turn: turnOf("n1"), heardMs: 300, elapsedMs: 1_000 },
    { mode: "fallback", outcome: "ended", turn: turnOf("n2"), elapsedMs: 500 },
  ]);
});

it("leaves nothing of a call for the next one to measure", () => {
  const timing = createCallTurnTiming((event) => reports.push(event));
  timing.heard();
  timing.transcribing();
  tick(5_000);
  timing.transcribed();
  timing.clear();
  timing.sent("regular", () => undefined).finish("ended");
  expect(reports).toEqual([{ mode: "regular", outcome: "ended", elapsedMs: 0 }]);
});
