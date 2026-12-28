import type { LiveVoiceCallMessage } from "@secondfire/contracts/voice-live";
import { liveSound } from "@secondfire/core";
import {
  createLogger,
  createTestSink,
  getLogger,
  installLogger,
  runWithLogContext,
} from "@secondfire/logging";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveVoiceFloor } from "./live-voice-floor.js";
import { callAnswer } from "./secondfire-call-answer.js";
import { callTurnKey } from "./secondfire-call-turns.js";
import { LivePace } from "./secondfire-live-pace.js";

const clip = Buffer.alloc(48000, 1).toString("base64");
const previous = getLogger();
let sink: ReturnType<typeof createTestSink>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  sink = createTestSink();
  installLogger(createLogger({ service: "test", sinks: [sink] }));
});
afterEach(() => {
  installLogger(previous);
  vi.useRealTimers();
});
const tick = (ms: number) => vi.advanceTimersByTime(ms);
async function setup(prepared = Promise.resolve<string | undefined>(clip)) {
  const floor = new LiveVoiceFloor();
  const sent: LiveVoiceCallMessage[] = [];
  const asked = vi.fn();
  const cut = vi.fn();
  const pace = new LivePace(floor, { send: (m) => sent.push(m), cut });
  const gate = callAnswer(
    floor,
    "ios",
    () => ({ model: { say: asked, answer: vi.fn(), session: undefined } }),
    pace,
  );
  gate.speaks("it");
  pace.prepare(prepared);
  await vi.advanceTimersByTimeAsync(0);
  const start = (id = "one", active = true) => {
    gate.accept({ type: "transcript", speaker: "party", text: "private question" });
    gate.begin(id, `call:private:live-${id}`);
    if (active) pace.active(id);
  };
  const audio = () => sent.flatMap((m) => (m.type === "audio" ? [m] : []));
  return { pace, gate, floor, asked, cut, start, audio, sent };
}
it.each([
  // Synthetic handoff, work duration, device lead, delivery overhead, wait and useful sound.
  [1200, 2500, 70, 50, 2770, 4320],
  [1100, 5000, 70, 60, 2670, 6730],
  [1000, 9500, 80, 50, 2580, 11130],
])(
  "separates the wait from useful audio after a %i ms handoff",
  async (handoff, work, lead, residual, newCue, newUseful) => {
    const { pace, gate, floor, start, audio, asked } = await setup();
    const player = liveSound((m) => pace.receipt(m));
    runWithLogContext({ userId: "private user", runId: "private run" }, () => {
      player.voiced();
      pace.voiced();
      tick(handoff);
      start();
      tick(1499);
      expect(audio()).toHaveLength(0);
      tick(1);
      const cue = audio()[0]!;
      expect(cue.payload).toBe(clip);
      expect(asked).not.toHaveBeenCalled();
      player.received(cue.sound);
      tick(lead);
      player.started();
      const left = work - 1500 - lead;
      if (left >= 1000) {
        tick(1000);
        player.drained();
        tick(left - 1000);
      } else tick(left);
      gate.ready("one");
      floor.speak({
        unprompted: false,
        stillTrue: () => true,
        say: () => {
          pace.admitted("one");
          pace.access("one");
          setTimeout(() => gate.answer("one", "private answer", true, "answer"), residual);
        },
      });
      // Model a half second between delivery and the first answer packet.
      tick(residual + 500);
      const forwarded = gate.accept({ type: "audio", payload: "private audio" });
      expect(forwarded).toHaveLength(1);
      player.received(pace.audio().sound);
      tick(lead);
      player.started();
    });
    const events = sink.events.filter((e) => e.message === "voice.live");
    const played = events.filter((e) => e.stage === "started");
    expect(played.map((e) => [e.kind, e.sinceVoiceMs])).toEqual([
      ["cue", newCue],
      ["answer", newUseful],
    ]);
    expect(events.map((e) => e.stage)).toEqual(
      expect.arrayContaining([
        "voice_end",
        "transcript",
        "handoff",
        "active",
        "prepared",
        "ready",
        "floor",
        "admitted",
        "access",
        "delivery",
      ]),
    );
    expect(events.every((e) => e.key === callTurnKey("call:private:live-one"))).toBe(true);
    expect(JSON.stringify(events)).not.toContain("private");
    expect(events.find((e) => e.stage === "delivery")?.ms).toBe(handoff + work + residual);
  },
);
it("replaces the startup reservation with actual queued PCM, including a second chunk", () => {
  const floor = new LiveVoiceFloor();
  const next = vi.fn();
  floor.speak({ say: () => {}, unprompted: false, stillTrue: () => true });
  floor.speak({ say: next, unprompted: false, stillTrue: () => true });
  tick(200);
  floor.modelSpoke(clip);
  tick(100);
  floor.modelSpoke(clip);
  tick(1899);
  expect(next).not.toHaveBeenCalled();
  tick(1);
  expect(next).toHaveBeenCalledOnce();
});
it("cuts a playing wait before the result and never forwards an autonomous guess", async () => {
  const { gate, floor, cut, start, audio } = await setup();
  start();
  tick(1500);
  expect(audio()).toHaveLength(1);
  tick(100);
  gate.ready("one");
  expect(cut).toHaveBeenCalledOnce();
  expect(floor.reason()).toBe("free");
  expect(gate.accept({ type: "audio", payload: "guess" })).toEqual([]);
  expect(gate.accept({ type: "transcript", speaker: "agent", text: "Invented claim." })).toEqual(
    [],
  );
});
it.each(["resumed", "interrupted", "hung up", "no work", "fast result"])(
  "suppresses a queued wait when %s",
  async (cause) => {
    const { gate, floor, pace, start, audio, asked } = await setup();
    start("one", cause !== "no work");
    floor.hold();
    tick(1500);
    if (cause === "resumed") pace.voiced();
    if (cause === "interrupted") gate.accept({ type: "speech_started" });
    if (cause === "hung up") {
      pace.end();
      gate.end(false);
    }
    if (cause === "fast result") gate.ready("one");
    floor.release({ catchUpMs: 0, replayMs: 0 });
    tick(30000);
    expect(audio()).toHaveLength(0);
    expect(asked).not.toHaveBeenCalled();
    expect(
      sink.events.some((e) => e.stage === (cause === "no work" ? "prepared" : "cancelled")),
    ).toBe(true);
  },
);
it("stops a wait on caller audio and allows exactly one new wait on the next request", async () => {
  const { gate, pace, start, audio, cut, sent } = await setup();
  start();
  tick(1500);
  expect(sent[1]).toMatchObject({ type: "transcript", cue: true });
  pace.voiced();
  gate.cue();
  tick(2000);
  expect(cut).toHaveBeenCalledOnce();
  expect(audio()).toHaveLength(1);
  gate.delivered("one", "", false, "joined");
  start("two");
  tick(1500);
  gate.cue();
  tick(32000);
  expect(audio().map((a) => a.sound?.key)).toEqual(
    ["one", "two"].map((id) => callTurnKey(`call:private:live-${id}`)),
  );
});
it("falls back to the checked reader after a failed preparation", async () => {
  const { start, asked, audio, gate } = await setup(Promise.reject(new Error("offline")));
  start();
  tick(1500);
  expect(asked).toHaveBeenCalledWith("Un attimo, guardo.", ["one"]);
  expect(audio()).toEqual([]);
  expect(gate.accept({ type: "audio", payload: "unverified" })).toEqual([]);
  expect(sink.events.some((e) => e.stage === "unavailable")).toBe(true);
});
it("ends a wait on player drain and ignores a late acknowledgement from another request", async () => {
  const { gate, floor, pace, start, audio } = await setup();
  start();
  tick(1500);
  const receipt = {
    type: "sound",
    sound: audio()[0]!.sound!,
    event: "drained",
    delayMs: 900,
  } as const;
  tick(900);
  pace.receipt(receipt);
  expect(floor.reason()).toBe("free");
  gate.delivered("one", "", false, "joined");
  start("two");
  tick(1500);
  pace.receipt(receipt);
  expect(floor.reason()).toBe("cue");
  tick(1100);
  expect(floor.reason()).toBe("free");
});
it("lets old players drain by duration, and new players ignore unmarked legacy audio", async () => {
  const { floor, start, audio } = await setup();
  start();
  tick(1500);
  expect(audio()[0]?.payload).toBe(clip);
  tick(1099);
  expect(floor.reason()).toBe("cue");
  tick(1);
  expect(floor.reason()).toBe("free");
  const send = vi.fn();
  const player = liveSound(send);
  player.received(undefined);
  player.started();
  player.drained();
  expect(send).not.toHaveBeenCalled();
  player.received(audio()[0]?.sound);
  player.started(80);
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ event: "scheduled", delayMs: 80 }));
});

it("waits for the actual drain when playback starts late without adding the old reservation", async () => {
  const { pace, floor, start, audio } = await setup();
  start();
  tick(1500);
  tick(350);
  const sound = audio()[0]!.sound!;
  pace.receipt({ type: "sound", sound, event: "started", delayMs: 100 });
  tick(999);
  expect(floor.reason()).toBe("cue");
  tick(1);
  pace.receipt({ type: "sound", sound, event: "drained", delayMs: 1100 });
  expect(floor.reason()).toBe("free");
  expect(sink.events.filter((e) => e.stage === "drained")).toHaveLength(1);
});

it("ignores an impossible drain without losing the later valid receipt", async () => {
  const { pace, floor, start, audio } = await setup();
  start();
  tick(1500);
  const sound = audio()[0]!.sound!;
  const drain = (delayMs: number) =>
    pace.receipt({ type: "sound", sound, event: "drained", delayMs });
  drain(0);
  expect(floor.reason()).toBe("cue");
  drain(1000);
  expect(floor.reason()).toBe("cue");
  tick(1000);
  drain(0);
  expect(floor.reason()).toBe("cue");
  drain(1000);
  expect(floor.reason()).toBe("free");
});
