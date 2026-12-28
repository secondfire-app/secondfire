import type { MessageBlock, ThreadSnapshot } from "@secondfire/contracts";
import {
  CALL_CUE_AFTER_MS,
  heardReplyOf,
  INTERIM_BARGE_IN_MS,
  runThreadSubscription,
} from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../query/rpc.js";
import { endCall, getSnapshot, startCall } from "./call-session";
import { callDictation as dictation } from "./dictation.js";
import type { SpeechSnapshot } from "./tts.js";
import { speaker } from "./tts.js";

vi.mock("@secondfire/core", async (load) => ({
  ...(await load<typeof import("@secondfire/core")>()),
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
let cursor = 3;
function thread(
  status: "running" | "completed" | null,
  blocks: MessageBlock[] = [],
  id = "reply-1",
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
const saved = (text: string, id?: string) => thread("completed", [{ kind: "text", text }], id);

async function askedCall() {
  vi.mocked(speaker.isSpeaking).mockReturnValue(false);
  Object.assign(speaker, { state: { status: "idle" } });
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
      Object.assign(speaker, { state: snapshot });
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
  await quick.thread(saved("Venerdì è libero."));
  speaker.line?.beforeSpeech();
  await tick(60_000);
  expect(speaker.aside).not.toHaveBeenCalled();
});

it("goes silent when the caller cuts in, and keeps only what was heard", async () => {
  const call = await askedCall();
  const reply = "Venerdì è libero. Lunedì hai il dentista alle dieci. E martedì niente.";
  await call.thread(saved(reply));
  call.speech({ status: "speaking", caption: "Venerdì è libero.", messageId: "reply-1" });
  await tick(2_000);
  const caption = "Lunedì hai il dentista alle dieci.";
  call.speech({ status: "speaking", caption, messageId: "reply-1" });
  await tick(900);
  call.interim("no aspetta un secondo");
  await tick(INTERIM_BARGE_IN_MS);
  expect(speaker.stop).toHaveBeenCalled();
  expect(getSnapshot()).toMatchObject({ phase: "listening" });
  expect(getSnapshot()?.exchanges.at(-1)).toEqual({
    role: "bot",
    text: "Venerdì è libero. Lunedì hai il…",
  });
});

const sentNonces = () =>
  [...vi.mocked(rpc.threads.send).mock.calls, ...vi.mocked(rpc.threads.followUp).mock.calls].map(
    ([input]) => input.clientNonce,
  );

async function cutCall() {
  const call = await askedCall();
  await call.thread(saved("Venerdì è libero. Lunedì hai il dentista."));
  call.speech({ status: "speaking", caption: "Venerdì è libero.", messageId: "reply-1" });
  await tick(900);
  return call;
}

it("points the server at the reply cut off and how far it was heard, and sends no words of it", async () => {
  const call = await cutCall();
  await call.say("aspetta, e martedì?");
  await call.thread(saved("Martedì niente.", "reply-2"));
  await call.say("E mercoledì?");
  expect(sentNonces().map(heardReplyOf)).toEqual([
    undefined,
    { messageId: "reply-1", chars: 11 },
    undefined,
  ]);
  expect(JSON.stringify(vi.mocked(rpc.threads.send).mock.calls)).not.toContain("libero");
});

it("keeps nothing of a call for the next one", async () => {
  const call = await cutCall();
  call.interim("no aspetta un secondo");
  await tick(INTERIM_BARGE_IN_MS);
  endCall();
  await tick(5_000);
  vi.clearAllMocks();
  await askedCall();
  expect(sentNonces().map(heardReplyOf)).toEqual([undefined]);
  endCall();
  await tick();
  const [times] = vi.mocked(rpc.analytics.voiceTiming).mock.calls.at(-1)!;
  expect(times).not.toHaveProperty("heardMs");
});

it("reports a turn's times with the message that carried it", async () => {
  const call = await askedCall();
  await tick(2_000);
  call.speech({ status: "preparing" });
  await tick(250);
  call.speech({ status: "speaking", caption: "Venerdì è libero." });
  await tick();
  expect(rpc.analytics.voiceTiming).toHaveBeenCalledExactlyOnceWith({
    mode: "regular",
    outcome: "playing",
    surface: "web",
    turn: { threadId: "thread-1", clientNonce: sentNonces()[0] },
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
