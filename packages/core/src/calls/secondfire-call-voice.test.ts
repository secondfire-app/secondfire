import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CALL_CLIP_LIMIT_MS, createCallClips } from "./secondfire-call-voice.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const failure = (status?: number) => Object.assign(new Error("no audio"), { status });
const onDevice = (utterance: string) => `device: ${utterance}`;
const live = new AbortController().signal;

it("asks once more after a server failure, and keeps the bot's own voice when that works", async () => {
  const render = vi.fn().mockRejectedValueOnce(failure(502)).mockResolvedValue("hosted");
  await expect(createCallClips(onDevice)("Hello.", render, live)).resolves.toBe("hosted");
  expect(render).toHaveBeenCalledTimes(2);
});

it("says the reply with the device's voice after two failures, and stays with it", async () => {
  const render = vi.fn().mockRejectedValue(failure(502));
  const clip = createCallClips(onDevice);
  await expect(clip("One.", render, live)).resolves.toBe("device: One.");
  expect(render).toHaveBeenCalledTimes(2);
  await expect(clip("Two.", render, live)).resolves.toBe("device: Two.");
  expect(render).toHaveBeenCalledTimes(2);
});

it("does not repeat a request the server refused", async () => {
  const render = vi.fn().mockRejectedValue(failure(402));
  await expect(createCallClips(onDevice)("One.", render, live)).resolves.toBe("device: One.");
  expect(render).toHaveBeenCalledOnce();
});

it("does not leave the caller in silence behind a server that never answers", async () => {
  const render = (signal: AbortSignal) =>
    new Promise<string>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  const said = vi.fn();
  void createCallClips(onDevice)("One.", render, live).then(said);
  await vi.advanceTimersByTimeAsync(CALL_CLIP_LIMIT_MS - 1);
  expect(said).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(said).toHaveBeenCalledWith("device: One.");
});

it("reports the failure when the device has no voice, and says nothing once stopped", async () => {
  const render = vi.fn().mockRejectedValue(failure(502));
  await expect(createCallClips(() => undefined)("One.", render, live)).rejects.toThrow("no audio");

  const call = new AbortController();
  const device = vi.fn(onDevice);
  const stopped = createCallClips(device)(
    "One.",
    async () => {
      call.abort();
      throw failure(502);
    },
    call.signal,
  );
  await expect(stopped).rejects.toThrow();
  expect(device).not.toHaveBeenCalled();
});
