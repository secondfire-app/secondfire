import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PHONE_EXIT_MS, PhoneWatch } from "./secondfire-phone-watch.js";

const sound = (ms: number, byte: number) => Buffer.alloc(ms * 8, byte).toString("base64");
const VOICE = sound(20, 0x10);

beforeEach(() => {
  vi.stubEnv("SECONDFIRE_PHONE_AGENT_VOICES", "1");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function call({ opening = false, onHold = false } = {}) {
  const end = vi.fn();
  const watch = new PhoneWatch();
  const state = { onHold };
  watch.opened({ opening, onHold: () => state.onHold, end });
  return {
    watch,
    end,
    state,
    speaks: (ms: number) => {
      for (let at = 0; at < ms; at += 20) {
        vi.advanceTimersByTime(20);
        watch.caller(VOICE);
      }
    },
    says: (text: string) => watch.event({ type: "transcript", speaker: "party", text }),
    asks: (name: string) =>
      watch.event({ type: "tool_call", callId: "call", name, arguments: "{}" }),
  };
}

it("gives the introduction its own limit, then counts words left unanswered from its end", () => {
  const { watch, end, says, speaks } = call({ opening: true });
  says("Pronto?");
  vi.advanceTimersByTime(PHONE_EXIT_MS.introduction - 1_000);
  expect(end).not.toHaveBeenCalled();
  watch.played();
  speaks(200);
  vi.advanceTimersByTime(PHONE_EXIT_MS.mute - 2_000);
  expect(end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3_000);
  expect(end.mock.calls).toEqual([["mute"]]);
});

it("ends an introduction that never finishes", () => {
  const { end } = call({ opening: true });
  vi.advanceTimersByTime(PHONE_EXIT_MS.introduction + 1_000);
  expect(end.mock.calls).toEqual([["introduction"]]);
});

it("does not take a chosen silence or a tool at work for a voice that broke", () => {
  const { watch, end, says, asks, speaks } = call();
  says("Attenda.");
  watch.event({ type: "turn_skipped" });
  vi.advanceTimersByTime(PHONE_EXIT_MS.mute + 5_000);
  speaks(200);
  says("Eccomi.");
  asks("available_times");
  vi.advanceTimersByTime(PHONE_EXIT_MS.mute + 5_000);
  expect(end).not.toHaveBeenCalled();
});

it("does not wait for an answer to a yes said over its own sentence", () => {
  const { watch, end, says } = call();
  watch.agent(sound(5_000, 0x10));
  says("Sì.");
  vi.advanceTimersByTime(PHONE_EXIT_MS.mute + 5_000);
  expect(end).not.toHaveBeenCalled();
});

it("ends a line where nobody speaks, not counting its own sentences", () => {
  const { watch, end } = call();
  watch.agent(sound(30_000, 0x10));
  vi.advanceTimersByTime(PHONE_EXIT_MS.silence + 25_000);
  expect(end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(7_000);
  expect(end.mock.calls).toEqual([["silence"]]);
});

it("waits longer on hold and while the owner is asked, though not forever", () => {
  const held = call({ onHold: true });
  const asked = call();
  asked.asks("ask_user");
  vi.advanceTimersByTime(PHONE_EXIT_MS.waiting - 2_000);
  expect(held.end).not.toHaveBeenCalled();
  expect(asked.end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(4_000);
  expect(held.end.mock.calls).toEqual([["hold"]]);
  expect(asked.end.mock.calls).toEqual([["silence"]]);
});

it("takes over a voice that closed with an error, and leaves other engines alone", () => {
  const { watch, end } = call();
  expect(watch.event({ type: "closed", error: "lost" })).toBe(true);
  expect(end.mock.calls).toEqual([["lost"]]);
  const other = new PhoneWatch();
  other.opened(undefined);
  expect(other.event({ type: "closed", error: "lost" })).toBe(false);
});
