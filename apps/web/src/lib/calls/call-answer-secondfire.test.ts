import type { MessageBlock, ThreadSnapshot } from "@rakazo/contracts";
import { CALL_CUE_AFTER_MS, INTERIM_BARGE_IN_MS, runThreadSubscription } from "@rakazo/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../query/rpc.js";
import { endCall, getSnapshot, startCall } from "./call-session";
import { callDictation as dictation } from "./dictation.js";
import type { SpeechSnapshot } from "./tts.js";
import { speaker } from "./tts.js";

vi.mock("@rakazo/core", async (load) => ({
  ...(await load<typeof import("@rakazo/core")>()),
  runThreadSubscription: vi.fn(async () => undefined),
}));
vi.mock("./call-pickup.js", () => ({ pickUp: async () => undefined }));
vi.mock("../locale/i18n.js", () => ({ getActiveUiLocale: () => "it" }));
vi.mock("./dictation.js", () => ({
  recognitionLanguage: () => "it-IT",
  usesServerDictation: () => false,
  dictation: { state: { status: "idle" }, stop: vi.fn() },
  ENDPOINT_SILENCE_MS: 1_200,
  callDictation: {
    recording: false,
    recordingOrStarting: false,
    listen: vi.fn(async () => undefined),
    stop: vi.fn(),
    subscribe: vi.fn(() => () => undefined),
  },
}));
vi.mock("./tts.js", () => ({
  speaker: {
    aside: vi.fn(async () => undefined),
    speak: vi.fn(async () => undefined),
    queue: vi.fn(async () => undefined),
    relabel: vi.fn(),
    stop: vi.fn(),
    unlock: vi.fn(),
    isSpeaking: vi.fn(() => false),
    subscribe: vi.fn(() => () => undefined),
    state: { status: "idle" },
  },
}));
vi.mock("../query/rpc.js", () => {
  const client = {
    analytics: { voiceTiming: vi.fn(async () => ({ ok: true })) },
    aiConsent: { status: vi.fn(async () => ({ recipients: [] })) },
    threads: { endCall: vi.fn(async () => ({})), get: vi.fn(), send: vi.fn(), followUp: vi.fn() },
  };
  return { rpc: client, createSpaceRpc: () => client, selectedSpaceId: () => null };
});

let runs = 0;
beforeEach(() => {
  vi.useFakeTimers();
  runs = 0;
  vi.mocked(speaker.isSpeaking).mockReturnValue(false);
  vi.mocked(rpc.threads.send).mockImplementation((async () => ({
    runId: `run-${++runs}`,
    taskId: "task",
  })) as never);
  vi.mocked(rpc.threads.followUp).mockResolvedValue({ taskId: "task" } as never);
  vi.mocked(rpc.threads.get).mockResolvedValue(thread(null) as never);
});
afterEach(() => {
  endCall();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const said = () => vi.mocked(speaker.queue).mock.calls.map(([text]) => text);
let cursor = 3;
function thread(
  status: "running" | "completed" | null,
  blocks: MessageBlock[] = [],
  id = "progress:run-1",
): ThreadSnapshot {
  return {
    botId: "bot",
    threadId: "thread-1",
    cursor: ++cursor,
    olderCursor: null,
    run: status && ({ id: "run-1", status } as never),
    messages: blocks.length ? [{ id, runId: "run-1", role: "bot", blocks } as never] : [],
  };
}
const answering = (text: string, answer: "writing" | "complete") =>
  thread("running", [{ kind: "progress", text, shown: true, answer }]);

async function askedCall() {
  startCall({ botId: "bot", botName: "Ada" });
  await tick();
  const speech = vi.mocked(speaker.subscribe).mock.calls.at(-1)![0];
  const heard = vi.mocked(dictation.subscribe).mock.calls.at(-1)![0];
  const say = async (text: string) => {
    vi.mocked(dictation.listen).mock.calls.at(-1)![0]!.onFinal!(text);
    await tick();
  };
  await say("Cosa c'è venerdì?");
  return {
    say,
    interim: (transcript: string) => heard({ status: "listening", transcript } as never),
    speech: (snapshot: SpeechSnapshot) => {
      vi.mocked(speaker.isSpeaking).mockReturnValue(snapshot.status !== "idle");
      speech(snapshot);
    },
    thread: async (next: ThreadSnapshot) => {
      vi.mocked(rpc.threads.get).mockResolvedValue(next as never);
      await vi.mocked(runThreadSubscription).mock.calls.at(-1)![0].refresh();
      await tick();
    },
  };
}

it("says the wait line aloud when the bot is silent, and not when the reply comes first", async () => {
  await askedCall();
  await tick(CALL_CUE_AFTER_MS - 1);
  expect(speaker.aside).not.toHaveBeenCalled();
  await tick(60_000);
  expect(vi.mocked(speaker.aside).mock.calls.map(([line]) => line)).toEqual(["Un attimo, guardo."]);
  endCall();

  vi.mocked(speaker.aside).mockClear();
  const quick = await askedCall();
  await quick.thread(answering("Venerdì è libero.", "complete"));
  speaker.line?.beforeSpeech();
  await tick(60_000);
  expect(speaker.aside).not.toHaveBeenCalled();
});

it("says a complete answer and gives the turn back before the reply is saved", async () => {
  const call = await askedCall();
  await call.thread(answering("Venerdì è libero. Prenoto?", "complete"));
  expect(said()).toEqual(["Venerdì è libero. Prenoto?"]);
  call.speech({ status: "speaking", caption: "Venerdì è libero. Prenoto?" });
  call.speech({ status: "idle" });
  await tick();
  expect(getSnapshot()?.phase).toBe("listening");

  // The caller asks again before the first reply is saved: it must not pass for the new one.
  await call.say("E lunedì?");
  expect(getSnapshot()?.phase).toBe("thinking");
  await call.thread(
    thread("completed", [{ kind: "text", text: "Venerdì è libero. Prenoto?" }], "reply-1"),
  );
  await tick(5_000);
  expect(getSnapshot()?.phase).toBe("thinking");
  expect(said()).toHaveLength(1);
});

it("stops an answer the bot took back, and forgets it on screen", async () => {
  const call = await askedCall();
  await call.thread(answering("Venerdì è libero. Pre", "writing"));
  call.speech({ status: "speaking", caption: "Venerdì è libero." });
  vi.mocked(speaker.stop).mockImplementation(() => call.speech({ status: "idle" }));
  await call.thread(thread("running"));
  await tick(5_000);
  expect(speaker.stop).toHaveBeenCalled();
  expect(getSnapshot()).toMatchObject({
    phase: "thinking",
    exchanges: [{ role: "user", text: "Cosa c'è venerdì?" }],
  });
  await call.thread(answering("Venerdì sei occupato.", "complete"));
  expect(said().at(-1)).toBe("Venerdì sei occupato.");
  vi.mocked(speaker.stop).mockReset();
});

it("goes silent when the caller cuts in, and keeps only what was heard", async () => {
  const call = await askedCall();
  await call.thread(answering("Venerdì è libero. Lunedì hai il dentista alle dieci. E", "writing"));
  call.speech({ status: "speaking", caption: "Venerdì è libero." });
  await tick(2_000);
  call.speech({ status: "speaking", caption: "Lunedì hai il dentista alle dieci." });
  await tick(900);
  call.interim("no aspetta un secondo");
  await tick(INTERIM_BARGE_IN_MS);
  expect(speaker.stop).toHaveBeenCalled();
  expect(getSnapshot()).toMatchObject({ phase: "listening" });
  expect(getSnapshot()?.exchanges.at(-1)).toEqual({
    role: "bot",
    text: "Venerdì è libero. Lunedì hai il…",
  });

  // The rest of that answer is not said over the caller, even once it is saved.
  const reply = "Venerdì è libero. Lunedì hai il dentista alle dieci. E martedì niente.";
  await call.thread(thread("completed", [{ kind: "text", text: reply }], "reply-1"));
  expect(said()).toHaveLength(1);
  expect(speaker.speak).not.toHaveBeenCalled();
});

it("tells the bot how much of its answer was heard before the caller cut in", async () => {
  const call = await askedCall();
  await call.thread(answering("Venerdì è libero. Lunedì hai il dentista.", "complete"));
  call.speech({ status: "speaking", caption: "Venerdì è libero." });
  await tick(900);
  await call.say("aspetta, e martedì?");
  await call.thread(answering("Martedì niente.", "complete"));
  await call.say("E mercoledì?");
  const sent = [
    ...vi.mocked(rpc.threads.send).mock.calls,
    ...vi.mocked(rpc.threads.followUp).mock.calls,
  ];
  const turns = sent.map(([input]) => input.callTurn);
  expect(turns.map((turn) => turn?.heard)).toEqual([undefined, "Venerdì è…", undefined]);
  expect(new Set(turns.map((turn) => turn?.key)).size).toBe(3);
});

it("reports a turn's times under the key sent with it", async () => {
  const call = await askedCall();
  await tick(2_000);
  call.speech({ status: "preparing" });
  await tick(250);
  call.speech({ status: "speaking", caption: "Venerdì è libero." });
  await tick();
  const key = vi.mocked(rpc.threads.send).mock.calls[0]![0].callTurn!.key;
  expect(rpc.analytics.voiceTiming).toHaveBeenCalledExactlyOnceWith({
    mode: "regular",
    outcome: "playing",
    surface: "web",
    turnKey: key,
    replyReadyMs: 2_000,
    playbackStartMs: 2_250,
    elapsedMs: 2_250,
  });

  call.speech({ status: "idle" });
  call.interim("E lunedì");
  await tick(1_200);
  await call.say("E lunedì?");
  endCall();
  await tick();
  expect(rpc.analytics.voiceTiming).toHaveBeenLastCalledWith(
    expect.objectContaining({ outcome: "ended", heardMs: 1_200 }),
  );
});
