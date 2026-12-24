import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AiConsentBlocked } from "../account/ai-consent.js";
import {
  CALL_CLIP_LIMIT_MS,
  createCallClips,
  VOICE_NOT_SENT,
  voiceRequestError,
} from "./secondfire-call-voice.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const failure = (status: number, code?: string) =>
  voiceRequestError("no audio", { status }, { code });
const onDevice = (utterance: string) => `device: ${utterance}`;
const live = new AbortController().signal;

it("asks again only when the server says the text never left it", async () => {
  const render = vi
    .fn()
    .mockRejectedValueOnce(failure(503, VOICE_NOT_SENT))
    .mockResolvedValue("hosted");
  await expect(createCallClips(onDevice).render("Hello.", render, live)).resolves.toBe("hosted");
  expect(render).toHaveBeenCalledTimes(2);
});

it.each([
  ["a server error", failure(502)],
  ["a voice that is unavailable", failure(503)],
  ["a lost connection", new TypeError("Failed to fetch")],
])("never pays twice after %s: the device says it, and the rest", async (_name, error) => {
  const render = vi.fn().mockRejectedValue(error);
  const clips = createCallClips(onDevice);
  await expect(clips.render("One.", render, live)).resolves.toBe("device: One.");
  await expect(clips.render("Two.", render, live)).resolves.toBe("device: Two.");
  expect(render).toHaveBeenCalledOnce();
});

it.each([401, 402, 403])("shows a %i refusal instead of covering it", async (status) => {
  const device = vi.fn(onDevice);
  const refusal = failure(status);
  const clips = createCallClips(device);
  await expect(clips.render("One.", () => Promise.reject(refusal), live)).rejects.toBe(refusal);
  expect(() => clips.unprepared("One.", refusal)).toThrow(refusal);
  expect(device).not.toHaveBeenCalled();
});

it("does not leave the caller in silence behind a server that never answers", async () => {
  const render = vi.fn(
    (signal: AbortSignal) =>
      new Promise<string>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  );
  const said = vi.fn();
  void createCallClips(onDevice).render("One.", render, live).then(said);
  await vi.advanceTimersByTimeAsync(CALL_CLIP_LIMIT_MS - 1);
  expect(said).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(said).toHaveBeenCalledWith("device: One.");
  expect(render).toHaveBeenCalledOnce();
});

it("keeps a text it could not prepare on the device, consent unanswered or not", async () => {
  const offline = new TypeError("Failed to fetch");
  for (const error of [offline, new AiConsentBlocked(offline.message, offline)]) {
    const render = vi.fn(async () => "hosted");
    const clips = createCallClips(onDevice);
    expect(clips.unprepared("One.", error)).toEqual(["One."]);
    await expect(clips.render("One.", render, live)).resolves.toBe("device: One.");
    expect(render).not.toHaveBeenCalled();

    const silent = createCallClips(() => undefined);
    silent.unprepared("One.", error);
    await expect(silent.render("One.", render, live)).rejects.toBe(error);
    expect(render).not.toHaveBeenCalled();
  }
  const refused = new AiConsentBlocked("AI_CONSENT_REQUIRED", new Error("AI_CONSENT_REQUIRED"));
  expect(() => createCallClips(onDevice).unprepared("One.", refused)).toThrow(refused);
});

it("says nothing once stopped", async () => {
  const call = new AbortController();
  const device = vi.fn(onDevice);
  const stopped = createCallClips(device).render(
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
