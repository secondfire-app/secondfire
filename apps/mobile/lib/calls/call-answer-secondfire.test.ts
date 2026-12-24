import { CALL_ECHO_GUARD_MS } from "@rakazo/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MobileSnapshot } from "../api/mobile-types";
import type { CallDeps, DictationHandlers } from "./call-deps";
import { endCall, getSnapshot, startCall } from "./call-session";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("../native/haptics", () => ({ hapticImpact: vi.fn(), hapticSuccess: vi.fn() }));
vi.mock("../platform/monitoring", () => ({ reportMobileError: vi.fn() }));
vi.mock("../api/api", () => ({ rpc: vi.fn() }));
vi.mock("../api/api-server", () => ({ configureSessionEndHangUp: vi.fn() }));
vi.mock("../api/api-live", () => ({ subscribeThread: vi.fn() }));
vi.mock("../api/session", () => ({
  currentSessionGeneration: () => 1,
  subscribeSessionGeneration: vi.fn(),
}));
vi.mock("../i18n/i18n", () => ({ deviceLanguage: vi.fn(), getActiveUiLocale: vi.fn() }));
vi.mock("../voice/voice", () => ({ createSpeechOwner: () => Symbol(), setCallAudio: vi.fn() }));
vi.mock("../voice/voice-clip", () => ({ ExpectedTurnFailure: Error }));
vi.mock("./call-sounds", () => ({ playCallCue: vi.fn() }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  endCall();
  vi.useRealTimers();
});

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** The call's thread while run-1 writes an answer the server marked. */
const writing = (text: string, answer: "writing" | "complete"): MobileSnapshot => ({
  threadId: "thread-1",
  botId: "bot-1",
  cursor: 5,
  olderCursor: null,
  run: { id: "run-1", status: "running" },
  messages: text
    ? [
        {
          id: "progress:run-1",
          runId: "run-1",
          role: "bot",
          blocks: [{ kind: "progress", text, shown: true, answer }],
        },
      ]
    : [],
});

async function askedCall() {
  let handlers: DictationHandlers | undefined;
  let watch: Parameters<CallDeps["watch"]> | undefined;
  const spoken: { text: string; end: () => void }[] = [];
  const waits: string[] = [];
  const stopSpeaking = vi.fn();
  let runs = 0;
  startCall(
    { botId: "bot-1", botName: "Ada", transcribe: false },
    {
      audio: async () => undefined,
      cue: async () => undefined,
      waitSound: (action) => waits.push(action),
      dictate: async (next) => {
        handlers = next;
        return true;
      },
      send: async () => `run-${++runs}`,
      followUp: async () => undefined,
      endCall: async () => undefined,
      speak: (_botId, text) => new Promise((end) => spoken.push({ text, end })),
      stopSpeaking,
      watch: (...args) => {
        watch = args;
        args[3]({ ...writing("", "writing"), run: null });
        return () => undefined;
      },
    },
  );
  await tick();
  const ask = async (text: string) => {
    handlers?.onFinal(text);
    await tick();
  };
  await ask("What is on Friday?");
  return {
    spoken,
    waits,
    stopSpeaking,
    ask,
    interim: (text: string) => handlers?.onInterim(text),
    thread: async (thread: MobileSnapshot) => {
      watch?.[3](thread);
      await tick();
    },
    /** The run saves its reply: the feed reports the thread, then the reply. */
    save: async (text: string) => {
      const message = {
        id: "reply-1",
        runId: "run-1",
        role: "bot" as const,
        blocks: [{ kind: "text" as const, text }],
      };
      watch?.[3](
        {
          ...writing("", "complete"),
          run: { id: "run-1", status: "completed" },
          messages: [message],
        },
        message,
      );
      watch?.[1]("reply-1", text, "run-1");
      await tick();
    },
  };
}

it("says a complete answer and listens again before the reply is saved", async () => {
  const call = await askedCall();
  await call.thread(writing("Friday is free. Shall I book it?", "complete"));
  expect(call.spoken.map(({ text }) => text)).toEqual(["Friday is free. Shall I book it?"]);
  call.spoken[0]?.end();
  await tick(CALL_ECHO_GUARD_MS);
  expect(getSnapshot()?.phase).toBe("listening");

  // The caller is already answering when the reply is saved.
  call.interim("Yes, at");
  await call.save("Friday is free. Shall I book it?");
  await tick(CALL_ECHO_GUARD_MS);
  expect(getSnapshot()).toMatchObject({ phase: "listening", heard: "Yes, at" });
  expect(call.spoken).toHaveLength(1);
});

it("keeps waiting for the second of two questions when the first reply is saved late", async () => {
  const call = await askedCall();
  await call.thread(writing("Friday is free.", "complete"));
  call.spoken[0]?.end();
  await tick(CALL_ECHO_GUARD_MS);
  await call.ask("And on Monday?");
  expect(getSnapshot()?.phase).toBe("thinking");
  await call.save("Friday is free.");
  await tick(CALL_ECHO_GUARD_MS);
  expect(getSnapshot()?.phase).toBe("thinking");
  expect(call.spoken).toHaveLength(1);
});

it("stops an answer the bot took back, forgets it on screen, and says the new one", async () => {
  const call = await askedCall();
  await call.thread(writing("Friday is free. Shall I", "writing"));
  expect(getSnapshot()?.phase).toBe("speaking");
  call.waits.length = 0;
  await call.thread(writing("", "writing"));
  expect(call.stopSpeaking).toHaveBeenCalledOnce();
  expect(getSnapshot()?.phase).toBe("thinking");
  expect(call.waits).toEqual(["start"]);
  expect(getSnapshot()?.exchanges).toEqual([{ role: "user", text: "What is on Friday?" }]);
  // The speech that was cut off settles late and changes nothing.
  call.spoken[0]?.end();
  await tick(CALL_ECHO_GUARD_MS);
  expect(getSnapshot()?.phase).toBe("thinking");

  await call.thread(writing("Friday is taken from ten.", "complete"));
  expect(call.spoken.at(-1)?.text).toBe("Friday is taken from ten.");
  expect(getSnapshot()?.exchanges.at(-1)).toEqual({
    role: "bot",
    text: "Friday is taken from ten.",
  });
});
