import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CALL_CUE_AFTER_MS, createWaitCue } from "./secondfire-wait-cue.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A voice that needs `prepareMs` before it is heard and `sayMs` to say the line. */
function setup({ prepareMs = 200, sayMs = 1_000 } = {}) {
  const heard: string[] = [];
  const cue = createWaitCue({
    say: (line, signal, onAudible) =>
      new Promise<void>((resolve, reject) => {
        const timers = [
          setTimeout(() => {
            onAudible();
            heard.push(`says ${line}`);
          }, prepareMs),
          setTimeout(resolve, prepareMs + sayMs),
        ];
        signal.addEventListener("abort", () => {
          timers.forEach(clearTimeout);
          heard.push("cut");
          reject(signal.reason);
        });
      }),
    sound: { start: () => heard.push("sound on"), stop: () => heard.push("sound off") },
  });
  return { cue, heard };
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("says the line once after 1.5 seconds of silence, with the sound paused around it", async () => {
  const { cue, heard } = setup();
  cue.ask("Un attimo, guardo.");
  cue.waiting(true);
  await tick(CALL_CUE_AFTER_MS - 1);
  expect(heard).toEqual(["sound on"]);
  await tick(60_000);
  expect(heard).toEqual(["sound on", "sound off", "says Un attimo, guardo.", "sound on"]);
});

it("says nothing when the reply comes first, even while the line is being prepared", async () => {
  const early = setup();
  early.cue.ask("One moment.");
  await tick(CALL_CUE_AFTER_MS - 1);
  expect(early.cue.beforeSpeech()).toBeUndefined();
  await tick(60_000);
  expect(early.heard).toEqual([]);

  const preparing = setup();
  preparing.cue.ask("One moment.");
  await tick(CALL_CUE_AFTER_MS + 100);
  expect(preparing.cue.beforeSpeech()).toBeUndefined();
  await tick(60_000);
  expect(preparing.heard).toEqual(["cut"]);
});

it("lets a line already heard end before the reply, without starting the sound again", async () => {
  const { cue, heard } = setup();
  cue.ask("One moment.");
  cue.waiting(true);
  await tick(CALL_CUE_AFTER_MS + 300);
  cue.waiting(false);
  const reply = vi.fn();
  void cue.beforeSpeech()?.then(reply);
  await tick(800);
  expect(reply).not.toHaveBeenCalled();
  await tick(100);
  expect(reply).toHaveBeenCalledWith(true);
  expect(heard.filter((sound) => sound === "sound on")).toHaveLength(1);
});

it("stops at once on hang-up, and the reply that waited for it is not said", async () => {
  const { cue, heard } = setup();
  cue.ask("One moment.");
  await tick(CALL_CUE_AFTER_MS + 300);
  const reply = cue.beforeSpeech();
  cue.stop();
  await expect(reply).resolves.toBe(false);
  await tick(60_000);
  expect(heard).toEqual(["says One moment.", "cut"]);
});

it("counts again for the second of two questions, and stays quiet once dropped", async () => {
  const { cue, heard } = setup();
  cue.ask("First.");
  await tick(1_000);
  cue.ask("Second.");
  await tick(1_000);
  expect(heard).toEqual([]);
  await tick(5_000);
  expect(heard).toEqual(["says Second."]);
  cue.ask("Third.");
  cue.drop();
  await tick(5_000);
  expect(heard).toHaveLength(1);
});

it("keeps the call silent but working when the line cannot be said", async () => {
  const sound = { start: vi.fn(), stop: vi.fn() };
  const cue = createWaitCue({ say: () => Promise.reject(new Error("no voice")), sound });
  cue.waiting(true);
  cue.ask("One moment.");
  await tick(5_000);
  expect(cue.beforeSpeech()).toBeUndefined();
  expect(sound.stop).not.toHaveBeenCalled();
});
