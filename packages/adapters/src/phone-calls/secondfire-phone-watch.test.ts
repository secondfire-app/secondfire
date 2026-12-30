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
  const session = { instruct: vi.fn(), introduce: vi.fn(), introduced: vi.fn() };
  const mark = vi.fn<(id: string) => void>();
  const listener = opening ? ("new" as const) : ("told" as const);
  watch.opened({
    agent: { opening: { text: "", required: [], question: "", listener } } as never,
    session: session as never,
    streamId: "stream",
    mark,
    save: async () => {},
    wait: () => {},
    introduced: vi.fn(),
    onHold: () => state.onHold,
    end,
  });
  return {
    watch,
    end,
    state,
    session,
    /** The line plays the whole introduction. */
    introduced: async () => {
      watch.agent(sound(20, 0x10), "introduction");
      watch.event({ type: "introduction", sound: { itemId: "introduction", bytes: 160 } });
      vi.advanceTimersByTime(20);
      expect(
        watch.played({ type: "playback", id: mark.mock.calls[0]![0], streamId: "stream" }),
      ).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
    },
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

it("gives the introduction its own limit, then counts words left unanswered from its end", async () => {
  const { introduced, end, says, speaks } = call({ opening: true });
  says("Pronto?");
  vi.advanceTimersByTime(PHONE_EXIT_MS.introduction - 1_000);
  expect(end).not.toHaveBeenCalled();
  await introduced();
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

it("lets them look something up, then asks before it closes", () => {
  const { watch, end, says, speaks, session } = call();
  says("Aspetti, cerco l'agenda.");
  watch.event({ type: "turn_skipped" });
  vi.advanceTimersByTime(PHONE_EXIT_MS.silence + 30_000);
  expect(end).not.toHaveBeenCalled();
  expect(session.instruct).not.toHaveBeenCalled();
  // A page turned near the phone starts the wait over. It does not make it shorter.
  speaks(200);
  vi.advanceTimersByTime(PHONE_EXIT_MS.waiting - 2_000);
  expect(session.instruct).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3_000);
  expect(session.instruct).toHaveBeenCalledOnce();
  watch.agent(sound(1_000, 0x10));
  vi.advanceTimersByTime(PHONE_EXIT_MS.asked - 2_000);
  expect(end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5_000);
  expect(end.mock.calls).toEqual([["silence"]]);
});

it("counts the time to reply from their last finished sentence, and never while they talk", () => {
  const { end, says, speaks } = call();
  says("Allora, le spiego.");
  speaks(PHONE_EXIT_MS.mute - 2_000);
  says("Prima di tutto servono due documenti.");
  speaks(PHONE_EXIT_MS.mute + 5_000);
  expect(end).not.toHaveBeenCalled();
  says("Ha capito?");
  vi.advanceTimersByTime(PHONE_EXIT_MS.mute - 2_000);
  expect(end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3_000);
  expect(end.mock.calls).toEqual([["mute"]]);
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
  expect(asked.session.instruct).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(PHONE_EXIT_MS.asked);
  expect(asked.end.mock.calls).toEqual([["silence"]]);
});

it("waits as on hold once whoever listened went to fetch somebody", () => {
  const { watch, end, says, session } = call();
  says("Le passo il collega.");
  watch.event({ type: "listener_left" });
  vi.advanceTimersByTime(PHONE_EXIT_MS.waiting - 2_000);
  expect(end).not.toHaveBeenCalled();
  vi.advanceTimersByTime(4_000);
  expect(session.instruct).not.toHaveBeenCalled();
  expect(end.mock.calls).toEqual([["hold"]]);
});

it("takes over a voice that closed with an error, and leaves other engines alone", () => {
  const { watch, end } = call();
  expect(watch.event({ type: "closed", error: "lost" })).toBe(true);
  expect(end.mock.calls).toEqual([["lost"]]);
  const other = new PhoneWatch();
  other.opened(undefined);
  expect(other.event({ type: "closed", error: "lost" })).toBe(false);
});
