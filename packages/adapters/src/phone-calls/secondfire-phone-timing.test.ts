import { beforeEach, expect, it, vi } from "vitest";
import { PhoneTiming } from "./secondfire-phone-timing.js";

const sound = (ms: number, byte: number) => Buffer.alloc(ms * 8, byte).toString("base64");
const VOICE = sound(20, 0x10);
const SILENCE = sound(20, 0xff);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
});

function line() {
  const report = vi.fn();
  const timing = new PhoneTiming(report);
  const hears = (ms: number, frame: string) => {
    for (let at = 0; at < ms; at += 20) {
      vi.advanceTimersByTime(20);
      timing.caller(frame);
    }
  };
  return {
    timing,
    speaks: (ms: number) => hears(ms, VOICE),
    waits: (ms: number) => hears(ms, SILENCE),
    of: (stage: string) =>
      report.mock.calls.flatMap(([name, fields]) => (name === stage ? [fields] : [])),
  };
}

it("measures a reply from the last sound of the phrase, not from its pauses", () => {
  const { timing, speaks, waits, of } = line();
  timing.agent(sound(100, 0x10));
  waits(200);
  speaks(400);
  waits(500);
  speaks(400);
  waits(700);
  timing.agent(sound(100, 0x10));
  timing.agent(sound(100, 0x10));
  expect(of("reply")).toEqual([{ ms: 700 }]);
});

it("measures an interruption from its first sound to the emptied line", () => {
  const { timing, speaks, waits, of } = line();
  timing.agent(sound(5_000, 0x10));
  waits(1_000);
  speaks(240);
  timing.cleared();
  expect(of("stop")).toEqual([{ ms: 220 }]);
  timing.finish();
  expect(of("summary")).toEqual([{ replies: 0, stops: 1, stopMedianMs: 220, stopMaxMs: 220 }]);
});

it("measures an engine that stops before the voice counts as a phrase", () => {
  const { timing, speaks, waits, of } = line();
  timing.agent(sound(5_000, 0x10));
  waits(1_000);
  speaks(100);
  timing.cleared();
  expect(of("stop")).toEqual([{ ms: 80 }]);
});

it("does not count clicks, or a short yes said over the voice", () => {
  const { timing, speaks, waits, of } = line();
  timing.agent(sound(2_000, 0x10));
  waits(500);
  speaks(300);
  waits(4_000);
  timing.agent(sound(100, 0x10));
  waits(1_000);
  speaks(40);
  waits(1_000);
  timing.agent(sound(100, 0x10));
  expect(of("reply")).toEqual([]);
});
