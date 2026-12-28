import { AiConsentBlocked } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../query/rpc.js";
import { Speaker } from "./tts.js";
import { ensureVoiceConsent } from "./voice-consent.js";

vi.mock("../query/rpc.js", () => ({
  rpc: { voice: { prepare: vi.fn() } },
  selectedSpaceId: () => null,
  withSpaceHeaders: (headers: unknown) => headers,
}));
vi.mock("./voice-consent.js", () => ({
  ensureVoiceConsent: vi.fn(async () => undefined),
  invalidateVoiceConsent: vi.fn(),
}));

/** The clips and device sentences under way, oldest first; `end` lets one play out. */
let playing: { what: string; end: () => void }[];
let audioStatus: number;
let voices: object[];
let engine: EventTarget;

beforeEach(() => {
  playing = [];
  audioStatus = 200;
  voices = [{ lang: "it-IT", localService: true, name: "Alice" }];
  vi.mocked(rpc.voice.prepare).mockImplementation((async ({ text }: { text: string }) => ({
    ready: true,
    utterances: [text],
  })) as never);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) =>
      audioStatus === 200
        ? new Response(JSON.parse(init.body).text, { headers: { "content-type": "audio/mpeg" } })
        : new Response("{}", { status: audioStatus }),
    ),
  );
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:voice");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.stubGlobal(
    "Audio",
    class {
      onended: (() => void) | null = null;
      async play() {
        playing.push({ what: "clip", end: () => this.onended?.() });
      }
      pause() {}
      removeAttribute() {}
      load() {}
    },
  );
  const speechSynthesis = Object.assign(new EventTarget(), {
    getVoices: () => voices,
    speak: (speech: { text: string; onend: () => void }) =>
      playing.push({ what: `device: ${speech.text}`, end: () => speech.onend?.() }),
    cancel: vi.fn(),
  });
  engine = speechSynthesis;
  vi.stubGlobal("speechSynthesis", speechSynthesis);
  vi.stubGlobal("window", { speechSynthesis });
  vi.stubGlobal("navigator", { language: "it-IT", languages: ["it-IT"] });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      constructor(readonly text: string) {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const heard = () => playing.map(({ what }) => what);

it("says a call's reply with the computer's own voice, without paying for it twice", async () => {
  audioStatus = 502;
  const speaker = new Speaker();
  const said = speaker.speak("Venerdì è libero.", { callId: "call-1", spaceId: null });
  await vi.waitFor(() => expect(heard()).toEqual(["device: Venerdì è libero."]));
  expect(fetch).toHaveBeenCalledOnce();
  playing[0]?.end();
  await expect(said).resolves.toBeUndefined();
  expect(speaker.state.error).toBeUndefined();

  // Reading a message aloud outside a call still reports the failure on screen.
  await expect(speaker.speak("Venerdì è libero.", { spaceId: null })).resolves.toBeTruthy();
  expect(playing).toHaveLength(1);
});

it("says a call's reply when the network drops, but not around a refused question", async () => {
  vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"));
  vi.mocked(rpc.voice.prepare).mockRejectedValue(new TypeError("Failed to fetch"));
  const speaker = new Speaker();
  void speaker.speak("Va bene.", { callId: "call-1", spaceId: null });
  await vi.waitFor(() => expect(heard()).toEqual(["device: Va bene."]));
  speaker.stop();

  vi.mocked(ensureVoiceConsent).mockRejectedValueOnce(new AiConsentBlocked());
  await expect(speaker.speak("No.", { callId: "call-1", spaceId: null })).resolves.toBeTruthy();
  expect(playing).toHaveLength(1);
});

it("prepares the reply behind a line being heard, and says it once the line ends", async () => {
  const speaker = new Speaker();
  let lineEnds: Promise<boolean> | undefined;
  speaker.line = { beforeSpeech: () => lineEnds, stop: vi.fn() };
  const audible = vi.fn();
  const { signal } = new AbortController();
  lineEnds = speaker
    .aside("Un attimo, guardo.", { callId: "call-1", spaceId: null }, signal, audible)
    .then(() => true);
  await vi.waitFor(() => expect(audible).toHaveBeenCalledOnce());
  expect(speaker.state.status).toBe("idle");

  void speaker.speak("Venerdì è libero.", { callId: "call-1", spaceId: null });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(playing).toHaveLength(1);
  expect(speaker.state.status).toBe("preparing");
  playing[0]?.end();
  await vi.waitFor(() => expect(playing).toHaveLength(2));
  expect(speaker.state).toMatchObject({ status: "speaking", caption: "Venerdì è libero." });
});

it("cuts the line off with everything else", async () => {
  const speaker = new Speaker();
  const stop = new AbortController();
  speaker.line = { beforeSpeech: () => undefined, stop: () => stop.abort() };
  const line = speaker.aside("Un attimo.", { spaceId: null }, stop.signal, () => undefined);
  await vi.waitFor(() => expect(playing).toHaveLength(1));
  speaker.stop();
  await line;
  expect(stop.signal.aborted).toBe(true);
});

it.each([401, 402, 403])("shows a %i refusal instead of speaking over it", async (status) => {
  audioStatus = status;
  const speaker = new Speaker();
  await expect(
    speaker.speak("Va bene.", { callId: "call-1", spaceId: null }),
  ).resolves.toBeTruthy();
  expect(speaker.state.error).toBeTruthy();
  expect(playing).toEqual([]);
});

it("shows that no voice is set up instead of hiding it", async () => {
  vi.mocked(rpc.voice.prepare).mockResolvedValue({ ready: false } as never);
  const speaker = new Speaker();
  await expect(speaker.speak("Va bene.", { callId: "call-1", spaceId: null })).resolves.toContain(
    "voice provider",
  );
  expect(playing).toEqual([]);
});

it("replaces a reply that waits for the line, instead of saying both", async () => {
  const speaker = new Speaker();
  let lineEnds: Promise<boolean> | undefined;
  speaker.line = { beforeSpeech: () => lineEnds, stop: vi.fn() };
  const options = { callId: "call-1", spaceId: null };
  lineEnds = speaker
    .aside("Un attimo.", options, new AbortController().signal, () => undefined)
    .then(() => true);
  await vi.waitFor(() => expect(playing).toHaveLength(1));
  void speaker.queue("Venerdì è libero.", options);
  void speaker.speak("Venerdì è occupato.", options);
  expect(playing).toHaveLength(1);
  playing[0]?.end();
  await vi.waitFor(() => expect(playing).toHaveLength(2));
  expect(speaker.state.caption).toBe("Venerdì è occupato.");
  playing[1]?.end();
  await vi.waitFor(() => expect(speaker.state.status).toBe("idle"));
  expect(playing).toHaveLength(2);
});

it("has the computer's voices at hand before the first failure of a call", async () => {
  const alice = voices;
  voices = [];
  const getVoices = vi.spyOn(speechSynthesis, "getVoices");
  const speaker = new Speaker();
  speaker.unlock();
  expect(getVoices).toHaveBeenCalled();

  // A failure that comes sooner than the browser's list waits for it.
  audioStatus = 502;
  void speaker.speak("Va bene.", { callId: "call-1", spaceId: null });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  voices = alice;
  engine.dispatchEvent(new Event("voiceschanged"));
  await vi.waitFor(() => expect(heard()).toContain("device: Va bene."));
});
